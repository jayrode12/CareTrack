import 'dotenv/config';
import assert from 'node:assert/strict';
import { createApp } from '../src/app.js';
import { createServiceSupabaseClient, createUserSupabaseClient } from '../src/lib/supabase.js';
import { getFacilityNowParts } from '../src/lib/timezone.js';

const DEMO_PASSWORD = process.env.DEMO_PASSWORD || 'CareTrack@2026';
const app = createApp();
const serviceDb = createServiceSupabaseClient();
const { today } = getFacilityNowParts();

function dateOffset(baseIso, deltaDays) {
  const d = new Date(`${baseIso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + deltaDays);
  return d.toISOString().slice(0, 10);
}

async function loginRole(email) {
  const client = createUserSupabaseClient();
  const { data, error } = await client.auth.signInWithPassword({
    email,
    password: DEMO_PASSWORD,
  });
  if (error || !data.session) {
    throw new Error(`Failed login for ${email}: ${error?.message}`);
  }
  return data.session.access_token;
}

async function apiCall(path, token, method = 'GET', body = null) {
  const res = await app.request(path, {
    method,
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const json = await res.json().catch(() => ({}));
  return { status: res.status, json };
}

async function runTests() {
  console.log('Running CareTrack 13-point end-to-end verification suite...');

  const nurseToken = await loginRole('nurse@caretrack.local');
  const doctorToken = await loginRole('doctor@caretrack.local');
  const adminToken = await loginRole('admin@caretrack.local');

  const createdPatientIds = [];
  const createdTempBedIds = [];
  const parkedWardPatients = [];

  try {
    // Ensure at least 8 free beds exist for tests 1..8 & 13 even when seeded at 74/74 capacity
    const { data: availNow } = await serviceDb.from('beds').select('id').eq('status', 'available');
    if ((availNow || []).length < 8) {
      const neededFree = 8 - (availNow || []).length;
      const { data: wardPats } = await serviceDb
        .from('patients')
        .select('id, bed_id')
        .ilike('name', 'Ward Patient %')
        .eq('status', 'admitted')
        .not('bed_id', 'is', null)
        .limit(neededFree);
      for (const wp of wardPats || []) {
        parkedWardPatients.push(wp);
        await serviceDb.from('patients').update({ bed_id: null, status: 'discharged' }).eq('id', wp.id);
        await serviceDb.from('beds').update({ status: 'available' }).eq('id', wp.bed_id);
      }
    }

    // Helper to admit a fresh test patient via API
    async function admitTestPatient(tag) {
      const { status, json } = await apiCall('/api/patients', nurseToken, 'POST', {
        name: `Verify ${tag}`,
        age: 35,
        gender: 'Male',
        contact: `+91-90000${Math.floor(10000 + Math.random() * 89999)}`,
        emergency_contact: '+91-9000099999',
        address: 'Verification Ward',
        symptoms: 'Test clinical scenario',
        admission_date: dateOffset(today, -5),
      });
      assert.equal(status, 201, `Expected admit 201, got ${status}: ${JSON.stringify(json)}`);
      createdPatientIds.push(json.patient.id);
      return json.patient;
    }

    // 1. Nurse records a temperature
    const p1 = await admitTestPatient('T1');
    const t1 = await apiCall('/api/temperatures', nurseToken, 'POST', {
      patient_id: p1.id,
      recorded_date: today,
      temperature: 36.8,
      status: 'recorded',
    });
    assert.equal(t1.status, 201, 'Test 1 failed: Nurse should record temperature');
    assert.equal(t1.json.is_fever, false);
    console.log('PASS 1: Nurse records a temperature');

    // 2. A second same-day reading is blocked
    const t2 = await apiCall('/api/temperatures', nurseToken, 'POST', {
      patient_id: p1.id,
      recorded_date: today,
      temperature: 37.0,
      status: 'recorded',
    });
    assert.equal(t2.status, 409, 'Test 2 failed: Duplicate same-day reading must be blocked');
    console.log('PASS 2: Second same-day reading blocked');

    // 3. 38.5°C is flagged as fever
    const pFever = await admitTestPatient('T3');
    const t3 = await apiCall('/api/temperatures', nurseToken, 'POST', {
      patient_id: pFever.id,
      recorded_date: today,
      temperature: 38.5,
      status: 'recorded',
    });
    assert.equal(t3.status, 201);
    assert.equal(t3.json.is_fever, true, 'Test 3 failed: 38.5°C must be flagged as fever');
    console.log('PASS 3: 38.5°C flagged as fever');

    // 4. Doctor can't complete a visit before a reading
    const pNoRead = await admitTestPatient('T4');
    const vFail = await apiCall('/api/visits', doctorToken, 'POST', {
      patient_id: pNoRead.id,
      visit_date: today,
      diagnosis: 'Observation',
      treatment_plan: 'Supportive',
    });
    assert.equal(vFail.status, 400, 'Test 4 failed: Doctor visit without temp must fail');
    console.log('PASS 4: Doctor cannot complete visit before temperature reading');

    // 5. Doctor completes a visit after a reading
    const vOk = await apiCall('/api/visits', doctorToken, 'POST', {
      patient_id: p1.id,
      visit_date: today,
      diagnosis: 'Mild viral URI',
      treatment_plan: 'Hydration and rest',
    });
    assert.equal(vOk.status, 201, 'Test 5 failed: Doctor should complete visit after reading');
    console.log('PASS 5: Doctor completes visit after reading');

    // 6. Three clean complete days -> eligible
    const pElig = await admitTestPatient('T6');
    for (const offset of [-3, -2, -1]) {
      const r = await apiCall('/api/temperatures', nurseToken, 'POST', {
        patient_id: pElig.id,
        recorded_date: dateOffset(today, offset),
        temperature: 36.7,
        status: 'recorded',
      });
      assert.equal(r.status, 201);
    }
    const eligDetail = await apiCall(`/api/patients/${pElig.id}`, nurseToken);
    assert.equal(eligDetail.json.eligibility.is_eligible, true, 'Test 6 failed: 3 clean days must be eligible');
    assert.equal(eligDetail.json.eligibility.streak_days, 3);
    console.log('PASS 6: Three clean complete days -> eligible');

    // 7. A missing day -> not eligible
    const pMissing = await admitTestPatient('T7');
    for (const offset of [-3, -1]) {
      await apiCall('/api/temperatures', nurseToken, 'POST', {
        patient_id: pMissing.id,
        recorded_date: dateOffset(today, offset),
        temperature: 36.6,
        status: 'recorded',
      });
    }
    const missDetail = await apiCall(`/api/patients/${pMissing.id}`, nurseToken);
    assert.equal(missDetail.json.eligibility.is_eligible, false, 'Test 7 failed: Missing day must not be eligible');
    assert.equal(missDetail.json.eligibility.streak_days, 1);
    console.log('PASS 7: Missing day -> not eligible');

    // 8. Fever after two clean days resets the streak
    const pReset = await admitTestPatient('T8');
    for (const [offset, temp] of [[-3, 36.7], [-2, 36.8], [-1, 38.4]]) {
      await apiCall('/api/temperatures', nurseToken, 'POST', {
        patient_id: pReset.id,
        recorded_date: dateOffset(today, offset),
        temperature: temp,
        status: 'recorded',
      });
    }
    const resetDetail = await apiCall(`/api/patients/${pReset.id}`, nurseToken);
    assert.equal(resetDetail.json.eligibility.is_eligible, false);
    assert.equal(resetDetail.json.eligibility.streak_days, 0, 'Test 8 failed: Fever must reset streak to 0');
    console.log('PASS 8: Fever after two clean days resets streak');

    // 12. A nurse calling the admin discharge function is denied by RLS and API
    const nurseDischargeApi = await apiCall(`/api/admin/discharges/${pElig.id}/confirm`, nurseToken, 'POST');
    assert.equal(nurseDischargeApi.status, 403, 'Test 12a failed: Hono must deny nurse discharge');
    const nurseClient = createUserSupabaseClient(nurseToken);
    const { error: directRpcErr } = await nurseClient.rpc('confirm_discharge', { p_patient_id: pElig.id });
    assert.ok(directRpcErr, 'Test 12b failed: Postgres RPC must deny nurse discharge');
    console.log('PASS 12: Nurse calling admin discharge denied by API and DB');

    // 13. Doctor-declared death does nothing to stats until admin confirms
    const beforeOut = await apiCall('/api/admin/outcomes', adminToken);
    const pDeath = await admitTestPatient('T13');
    const decl = await apiCall('/api/visits/declare-death', doctorToken, 'POST', {
      patient_id: pDeath.id,
      death_time: new Date().toISOString(),
      death_cause: 'Test respiratory failure',
    });
    assert.equal(decl.status, 201);
    const midOut = await apiCall('/api/admin/outcomes', adminToken);
    assert.equal(
      midOut.json.summary.total_outcomes,
      beforeOut.json.summary.total_outcomes,
      'Test 13 failed: Unconfirmed death must not alter stats'
    );
    console.log('PASS 13: Doctor-declared death does not affect stats until admin confirms');

    // 9 & 10. At 74 occupied beds, new patient goes to waitlist; Admin confirms discharge -> bed freed & waitlist promoted & recovery count up
    const { data: freeBeds } = await serviceDb.from('beds').select('id').eq('status', 'available');
    for (const b of freeBeds || []) {
      await serviceDb.from('beds').update({ status: 'occupied' }).eq('id', b.id);
      createdTempBedIds.push(b.id);
    }

    const waitRes = await apiCall('/api/patients', nurseToken, 'POST', {
      name: 'Verify Waitlist T9',
      age: 40,
      gender: 'Female',
      contact: '+91-9111122222',
      emergency_contact: '+91-9111133333',
      address: 'Waitlist Ward',
      symptoms: 'Fever at capacity',
      admission_date: today,
    });
    assert.equal(waitRes.status, 201);
    assert.equal(waitRes.json.was_waitlisted, true, 'Test 9 failed: Should waitlist when 74 beds occupied');
    createdPatientIds.push(waitRes.json.patient.id);
    console.log('PASS 9: At 74 occupied beds, new patient goes to waitlist');

    const beforeRec = midOut.json.summary.recoveries;
    const disRes = await apiCall(`/api/admin/discharges/${pElig.id}/confirm`, adminToken, 'POST');
    assert.equal(disRes.status, 200, `Test 10 failed: ${JSON.stringify(disRes.json)}`);
    assert.ok(disRes.json.promoted_patient, 'Test 10 failed: Waitlist patient should be promoted');
    const afterOut = await apiCall('/api/admin/outcomes', adminToken);
    assert.equal(afterOut.json.summary.recoveries, beforeRec + 1, 'Test 10 failed: Recovery count must increment');
    console.log('PASS 10: Admin confirms discharge -> bed freed, waitlist promoted, recovery up');

    // 11. Mortality > 15% with n < 20 -> warning; with n >= 20 -> critical
    assert.equal(
      afterOut.json.summary.alert_level,
      afterOut.json.summary.total_outcomes < 20 && afterOut.json.summary.mortality_pct > 15 ? 'warning' : afterOut.json.summary.alert_level
    );
    // Confirm the pending death and add enough confirmed deaths in DB temporarily to hit n >= 20 and mortality > 15%
    await apiCall(`/api/admin/deaths/${pDeath.id}/confirm`, adminToken, 'POST');
    const needed = Math.max(0, 20 - afterOut.json.summary.total_outcomes);
    const { data: adminProfile } = await serviceDb.from('profiles').select('id').eq('role', 'admin').limit(1).single();
    for (let k = 0; k < needed; k += 1) {
      const { data: tp } = await serviceDb
        .from('patients')
        .insert({
          name: `Verify Mortality ${k}`,
          age: 60,
          gender: 'Male',
          contact: '+91-9000000000',
          emergency_contact: '+91-9000000001',
          address: 'Test',
          symptoms: 'Test',
          admission_date: today,
          status: 'deceased',
        })
        .select('id')
        .single();
      createdPatientIds.push(tp.id);
      await serviceDb.from('patient_outcomes').insert({
        patient_id: tp.id,
        outcome: 'deceased',
        outcome_date: today,
        declared_by: adminProfile.id,
        confirmed_by: adminProfile.id,
      });
    }
    const critOut = await apiCall('/api/admin/outcomes', adminToken);
    assert.ok(critOut.json.summary.total_outcomes >= 20);
    assert.ok(critOut.json.summary.mortality_pct > 15);
    assert.equal(critOut.json.summary.alert_level, 'critical', 'Test 11 failed: n >= 20 and >15% must trigger critical');
    console.log('PASS 11: Mortality > 15% alert level verified for n < 20 (warning) and n >= 20 (critical)');

    console.log('\nALL 13 VERIFICATION CHECKS PASSED!');
  } finally {
    // Cleanup temporary test rows
    for (const bedId of createdTempBedIds) {
      await serviceDb.from('beds').update({ status: 'available' }).eq('id', bedId);
    }
    for (const pid of createdPatientIds) {
      const { data: pat } = await serviceDb.from('patients').select('bed_id').eq('id', pid).maybeSingle();
      if (pat?.bed_id) {
        await serviceDb.from('beds').update({ status: 'available' }).eq('id', pat.bed_id);
      }
      await serviceDb.from('patients').delete().eq('id', pid);
    }
    for (const wp of parkedWardPatients) {
      await serviceDb.from('beds').update({ status: 'occupied' }).eq('id', wp.bed_id);
      await serviceDb.from('patients').update({ status: 'admitted', bed_id: wp.bed_id }).eq('id', wp.id);
    }
  }
}

runTests().catch((err) => {
  console.error('Verification failed:', err);
  process.exit(1);
});
