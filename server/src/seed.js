import 'dotenv/config';
import { createServiceSupabaseClient } from './lib/supabase.js';
import { getFacilityNowParts } from './lib/timezone.js';

const DEMO_PASSWORD = process.env.DEMO_PASSWORD || 'CareTrack@2026';

const DEMO_USERS = [
  { email: 'nurse@caretrack.local', full_name: 'Priya Sharma (Nurse)', role: 'nurse' },
  { email: 'doctor@caretrack.local', full_name: 'Dr. Arjun Mehta', role: 'doctor' },
  { email: 'admin@caretrack.local', full_name: 'Kavita Rao (Admin)', role: 'admin' },
];

function dateOffset(baseIso, deltaDays) {
  const d = new Date(`${baseIso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + deltaDays);
  return d.toISOString().slice(0, 10);
}

async function ensureDemoUsers(supabase) {
  const { data: listData, error: listErr } = await supabase.auth.admin.listUsers({
    page: 1,
    perPage: 200,
  });
  if (listErr) throw listErr;

  const existingByEmail = new Map((listData.users || []).map((u) => [u.email, u]));
  const ids = {};

  for (const spec of DEMO_USERS) {
    let user = existingByEmail.get(spec.email);
    if (!user) {
      const { data: created, error: createErr } = await supabase.auth.admin.createUser({
        email: spec.email,
        password: DEMO_PASSWORD,
        email_confirm: true,
        user_metadata: { full_name: spec.full_name, role: spec.role },
      });
      if (createErr) throw createErr;
      user = created.user;
    }

    const { error: profErr } = await supabase.from('profiles').upsert({
      id: user.id,
      full_name: spec.full_name,
      role: spec.role,
    });
    if (profErr) throw profErr;

    ids[spec.role] = user.id;
  }

  return ids;
}

async function seedFacility() {
  const supabase = createServiceSupabaseClient();
  const { today } = getFacilityNowParts();

  console.log(`Seeding CareTrack for facility date ${today}...`);
  const roleIds = await ensureDemoUsers(supabase);

  // Clean existing operational data so seed is repeatable
  await supabase.from('audit_logs').delete().neq('id', '00000000-0000-0000-0000-000000000000');
  await supabase.from('notifications').delete().neq('id', '00000000-0000-0000-0000-000000000000');
  await supabase.from('temperature_corrections').delete().neq('id', '00000000-0000-0000-0000-000000000000');
  await supabase.from('patient_outcomes').delete().neq('id', '00000000-0000-0000-0000-000000000000');
  await supabase.from('doctor_visits').delete().neq('id', '00000000-0000-0000-0000-000000000000');
  await supabase.from('temperature_records').delete().neq('id', '00000000-0000-0000-0000-000000000000');
  await supabase.from('patients').delete().neq('id', '00000000-0000-0000-0000-000000000000');
  await supabase.from('beds').delete().neq('id', '00000000-0000-0000-0000-000000000000');

  // Create 74 beds: R-101..R-137 (Beds A and B)
  const bedRows = [];
  for (let r = 101; r <= 137; r += 1) {
    bedRows.push({ room: `R-${r}`, bed_number: 'A', status: 'available' });
    bedRows.push({ room: `R-${r}`, bed_number: 'B', status: 'available' });
  }
  const { data: beds, error: bedsErr } = await supabase
    .from('beds')
    .insert(bedRows)
    .select('*');
  if (bedsErr) throw bedsErr;

  beds.sort((a, b) => `${a.room}-${a.bed_number}`.localeCompare(`${b.room}-${b.bed_number}`));

  // Helper to build 8 days (-7..0) of temperature curves
  // offsets: map from dayOffset (-7..0) -> number | { status: 'not_measured', reason: string }
  const admittedCases = [
    {
      code: 'P-1001',
      name: 'Aarav Patel',
      age: 42,
      gender: 'Male',
      contact: '+91-9810010001',
      emergency_contact: '+91-9810019001',
      address: '14 MG Road, Pune',
      symptoms: 'High fever, dry cough, fatigue',
      admissionOffset: -7,
      temps: { '-7': 38.6, '-6': 38.4, '-5': 38.1, '-4': 37.8, '-3': 38.0, '-2': 38.3, '-1': 38.2, '0': 38.7 },
      visitToday: false,
    },
    {
      code: 'P-1002',
      name: 'Meera Nair',
      age: 34,
      gender: 'Female',
      contact: '+91-9810010002',
      emergency_contact: '+91-9810019002',
      address: '22 Marine Drive, Kochi',
      symptoms: 'Rising fever, body ache',
      admissionOffset: -7,
      temps: { '-7': 37.2, '-6': 37.1, '-5': 37.3, '-4': 37.4, '-3': 37.2, '-2': 37.5, '-1': 38.1, '0': 38.9 },
      visitToday: false,
    },
    {
      code: 'P-1003',
      name: 'Rohan Verma',
      age: 29,
      gender: 'Male',
      contact: '+91-9810010003',
      emergency_contact: '+91-9810019003',
      address: '8 Civil Lines, Jaipur',
      symptoms: 'Moderate fever, sore throat (2 clean days)',
      admissionOffset: -7,
      temps: { '-7': 38.8, '-6': 38.5, '-5': 38.3, '-4': 38.1, '-3': 38.2, '-2': 36.8, '-1': 36.7 },
      visitToday: false,
    },
    {
      code: 'P-1004',
      name: 'Ananya Iyer',
      age: 31,
      gender: 'Female',
      contact: '+91-9810010004',
      emergency_contact: '+91-9810019004',
      address: '45 Adyar, Chennai',
      symptoms: 'Resolved viral fever (eligible for discharge)',
      admissionOffset: -8,
      temps: { '-7': 38.5, '-6': 38.2, '-5': 38.0, '-4': 37.9, '-3': 36.7, '-2': 36.8, '-1': 36.6 },
      visitToday: false,
    },
    {
      code: 'P-1005',
      name: 'Vikram Singh',
      age: 51,
      gender: 'Male',
      contact: '+91-9810010005',
      emergency_contact: '+91-9810019005',
      address: '19 Sector 17, Chandigarh',
      symptoms: 'Recovered respiratory infection (eligible + visit done)',
      admissionOffset: -9,
      temps: { '-7': 38.4, '-6': 38.1, '-5': 38.0, '-4': 37.6, '-3': 36.8, '-2': 36.7, '-1': 36.6, '0': 36.5 },
      visitToday: true,
    },
    {
      code: 'P-1006',
      name: 'Sneha Kulkarni',
      age: 27,
      gender: 'Female',
      contact: '+91-9810010006',
      emergency_contact: '+91-9810019006',
      address: '7 Kothrud, Pune',
      symptoms: 'Mild fever, missed reading on day -2',
      admissionOffset: -7,
      temps: {
        '-7': 38.2,
        '-6': 37.9,
        '-5': 37.6,
        '-4': 37.2,
        '-3': 36.7,
        '-2': { status: 'not_measured', reason: 'Patient sleeping / unavailable during round' },
        '-1': 36.6,
        '0': 36.7,
      },
      visitToday: false,
    },
    {
      code: 'P-1007',
      name: 'Kabir Deshmukh',
      age: 39,
      gender: 'Male',
      contact: '+91-9810010007',
      emergency_contact: '+91-9810019007',
      address: '33 Dharampeth, Nagpur',
      symptoms: 'Fever spike broke streak on day -2, awaiting doctor',
      admissionOffset: -7,
      temps: { '-7': 38.5, '-6': 38.1, '-5': 37.8, '-4': 37.4, '-3': 36.7, '-2': 38.4, '-1': 36.9, '0': 37.1 },
      visitToday: false,
    },
    {
      code: 'P-1008',
      name: 'Fatima Sheikh',
      age: 46,
      gender: 'Female',
      contact: '+91-9810010008',
      emergency_contact: '+91-9810019008',
      address: '11 Banjara Hills, Hyderabad',
      symptoms: 'Stable recovery, visit completed today',
      admissionOffset: -7,
      temps: { '-7': 38.3, '-6': 38.0, '-5': 37.9, '-4': 38.1, '-3': 37.5, '-2': 37.3, '-1': 37.1, '0': 37.2 },
      visitToday: true,
    },
    {
      code: 'P-1009',
      name: 'Deepika Joshi',
      age: 36,
      gender: 'Female',
      contact: '+91-9810010009',
      emergency_contact: '+91-9810019009',
      address: '55 Lalpur, Ranchi',
      symptoms: 'Eligible for discharge (3 clean days, pending today temp)',
      admissionOffset: -8,
      temps: { '-7': 38.6, '-6': 38.2, '-5': 37.9, '-4': 37.4, '-3': 36.7, '-2': 36.9, '-1': 36.8 },
      visitToday: false,
    },
    {
      code: 'P-1010',
      name: 'Suresh Menon',
      age: 68,
      gender: 'Male',
      contact: '+91-9810010010',
      emergency_contact: '+91-9810019010',
      address: '90 MG Road, Ernakulam',
      symptoms: 'Severe acute respiratory distress (pending death confirmation)',
      admissionOffset: -7,
      temps: { '-7': 39.1, '-6': 39.4, '-5': 39.6, '-4': 39.5, '-3': 39.8, '-2': 39.7, '-1': 39.9 },
      visitToday: false,
      pendingDeath: { cause: 'Acute respiratory failure secondary to viral pneumonia' },
    },
    {
      code: 'P-1011',
      name: 'Lakshmi Rao',
      age: 54,
      gender: 'Female',
      contact: '+91-9810010011',
      emergency_contact: '+91-9810019011',
      address: '4 Indiranagar, Bengaluru',
      symptoms: 'Persistent high fever, awaiting today temperature',
      admissionOffset: -7,
      temps: { '-7': 38.9, '-6': 38.7, '-5': 38.6, '-4': 38.5, '-3': 38.3, '-2': 38.5, '-1': 38.4 },
      visitToday: false,
    },
    {
      code: 'P-1012',
      name: 'Arjun Kapoor',
      age: 44,
      gender: 'Male',
      contact: '+91-9810010012',
      emergency_contact: '+91-9810019012',
      address: '62 Bandra West, Mumbai',
      symptoms: 'Fever today, reading done, awaiting doctor',
      admissionOffset: -7,
      temps: { '-7': 38.0, '-6': 37.8, '-5': 37.6, '-4': 37.5, '-3': 37.4, '-2': 37.6, '-1': 37.9, '0': 38.3 },
      visitToday: false,
    },
  ];

  const insertedAdmitted = [];
  let correctionTargetRecordId = null;

  for (let i = 0; i < admittedCases.length; i += 1) {
    const c = admittedCases[i];
    const bed = beds[i];
    await supabase.from('beds').update({ status: 'occupied' }).eq('id', bed.id);

    const { data: pat, error: patErr } = await supabase
      .from('patients')
      .insert({
        name: c.name,
        age: c.age,
        gender: c.gender,
        contact: c.contact,
        emergency_contact: c.emergency_contact,
        address: c.address,
        symptoms: c.symptoms,
        admission_date: dateOffset(today, c.admissionOffset),
        status: 'admitted',
        bed_id: bed.id,
      })
      .select('*')
      .single();
    if (patErr) throw patErr;
    insertedAdmitted.push(pat);

    const tempRows = [];
    for (const [offsetStr, val] of Object.entries(c.temps)) {
      const recDate = dateOffset(today, Number(offsetStr));
      if (typeof val === 'object') {
        tempRows.push({
          patient_id: pat.id,
          recorded_date: recDate,
          temperature: null,
          status: 'not_measured',
          not_measured_reason: val.reason,
          recorded_by: roleIds.nurse,
        });
      } else {
        tempRows.push({
          patient_id: pat.id,
          recorded_date: recDate,
          temperature: val,
          status: 'recorded',
          recorded_by: roleIds.nurse,
        });
      }
    }

    const { data: insertedTemps, error: tempErr } = await supabase
      .from('temperature_records')
      .insert(tempRows)
      .select('*');
    if (tempErr) throw tempErr;

    if (c.code === 'P-1003') {
      const target = insertedTemps.find((t) => t.recorded_date === dateOffset(today, -1));
      if (target) correctionTargetRecordId = target.id;
    }

    // Seed historical doctor visits for past days (-3, -1) and today if visitToday
    const visitRows = [
      {
        patient_id: pat.id,
        doctor_id: roleIds.doctor,
        visit_date: dateOffset(today, -3),
        diagnosis: 'Viral febrile illness under quarantine isolation',
        treatment_plan: 'Antipyretics PRN, oral hydration, daily monitoring',
        medication: 'Paracetamol 650mg TID',
        notes: 'Vitals stable, continue isolation protocol.',
        follow_up: 'Review after next temperature reading',
      },
    ];
    if (c.visitToday) {
      visitRows.push({
        patient_id: pat.id,
        doctor_id: roleIds.doctor,
        visit_date: today,
        diagnosis: 'Improving clinical course; afebrile',
        treatment_plan: 'Continue supportive hydration and monitor for discharge',
        medication: 'Vitamin C + Zinc OD',
        notes: 'Cleared clinical exam on morning rounds.',
        follow_up: 'Admin discharge review if eligible',
      });
    }
    const { error: visitErr } = await supabase.from('doctor_visits').insert(visitRows);
    if (visitErr) throw visitErr;

    if (c.pendingDeath) {
      const { error: deathErr } = await supabase.from('patient_outcomes').insert({
        patient_id: pat.id,
        outcome: 'deceased',
        outcome_date: today,
        declared_by: roleIds.doctor,
        confirmed_by: null,
        death_time: new Date().toISOString(),
        death_cause: c.pendingDeath.cause,
      });
      if (deathErr) throw deathErr;
    }
  }

  // Occupy remaining 62 beds so facility is at full 74/74 capacity (consistent with waitlisted patient)
  const remainingBeds = beds.slice(admittedCases.length);
  if (remainingBeds.length > 0) {
    const remainingBedIds = remainingBeds.map((b) => b.id);
    await supabase.from('beds').update({ status: 'occupied' }).in('id', remainingBedIds);

    const baselinePatients = remainingBeds.map((b, idx) => ({
      name: `Ward Patient ${idx + 1}`,
      age: 30 + (idx % 35),
      gender: idx % 2 === 0 ? 'Male' : 'Female',
      contact: `+91-98200${String(10000 + idx)}`,
      emergency_contact: `+91-98200${String(20000 + idx)}`,
      address: `${b.room} Quarantine Block`,
      symptoms: 'Recovering viral infection under observation',
      admission_date: dateOffset(today, -5),
      status: 'admitted',
      bed_id: b.id,
    }));

    const { data: baseInserted, error: baseErr } = await supabase
      .from('patients')
      .insert(baselinePatients)
      .select('id');
    if (baseErr) throw baseErr;

    const baseTemps = [];
    const baseVisits = [];
    for (const bp of baseInserted) {
      for (let d = -5; d <= -1; d += 1) {
        baseTemps.push({
          patient_id: bp.id,
          recorded_date: dateOffset(today, d),
          temperature: d === -1 ? 38.1 : 37.8,
          status: 'recorded',
          recorded_by: roleIds.nurse,
        });
      }
      baseTemps.push({
        patient_id: bp.id,
        recorded_date: today,
        temperature: 36.9,
        status: 'recorded',
        recorded_by: roleIds.nurse,
      });
      baseVisits.push({
        patient_id: bp.id,
        doctor_id: roleIds.doctor,
        visit_date: today,
        diagnosis: 'Resolving viral fever',
        treatment_plan: 'Continue hydration and daily monitoring',
        medication: 'Paracetamol PRN',
      });
    }
    const { error: btErr } = await supabase.from('temperature_records').insert(baseTemps);
    if (btErr) throw btErr;
    const { error: bvErr } = await supabase.from('doctor_visits').insert(baseVisits);
    if (bvErr) throw bvErr;
  }

  // Waitlisted patient
  const { error: waitErr } = await supabase.from('patients').insert({
    name: 'Neha Gupta',
    age: 33,
    gender: 'Female',
    contact: '+91-9810010013',
    emergency_contact: '+91-9810019013',
    address: '28 Gomti Nagar, Lucknow',
    symptoms: 'High fever 38.8°C, awaiting bed allocation',
    admission_date: today,
    status: 'waitlisted',
    bed_id: null,
    waitlist_priority: true,
  });
  if (waitErr) throw waitErr;

  // 10 Completed outcomes (8 recovered, 2 deceased -> n=10, mortality 20% amber warning)
  const completedOutcomes = [
    { code: 'P-1014', name: 'Rajesh Khanna', age: 38, gender: 'Male', outcome: 'recovered', offset: -6 },
    { code: 'P-1015', name: 'Pooja Deshpande', age: 28, gender: 'Female', outcome: 'recovered', offset: -5 },
    { code: 'P-1016', name: 'Nikhil Bansal', age: 41, gender: 'Male', outcome: 'recovered', offset: -4 },
    { code: 'P-1017', name: 'Sunita Devi', age: 52, gender: 'Female', outcome: 'recovered', offset: -4 },
    { code: 'P-1018', name: 'Karan Malhotra', age: 35, gender: 'Male', outcome: 'recovered', offset: -3 },
    { code: 'P-1019', name: 'Asha Krishnan', age: 47, gender: 'Female', outcome: 'recovered', offset: -2 },
    { code: 'P-1020', name: 'Tarun Bose', age: 30, gender: 'Male', outcome: 'recovered', offset: -1 },
    { code: 'P-1021', name: 'Divya Menon', age: 26, gender: 'Female', outcome: 'recovered', offset: -1 },
    { code: 'P-1022', name: 'Harish Chandra', age: 71, gender: 'Male', outcome: 'deceased', offset: -5, cause: 'Multi-organ failure' },
    { code: 'P-1023', name: 'Kamala Bai', age: 69, gender: 'Female', outcome: 'deceased', offset: -2, cause: 'Severe ARDS' },
  ];

  for (const oc of completedOutcomes) {
    const outcomeDate = dateOffset(today, oc.offset);
    const { data: oPat, error: oPatErr } = await supabase
      .from('patients')
      .insert({
        name: oc.name,
        age: oc.age,
        gender: oc.gender,
        contact: '+91-9810099999',
        emergency_contact: '+91-9810088888',
        address: 'Facility Historical Ward',
        symptoms: 'Quarantine viral infection',
        admission_date: dateOffset(today, oc.offset - 6),
        status: oc.outcome === 'recovered' ? 'discharged' : 'deceased',
        bed_id: null,
      })
      .select('*')
      .single();
    if (oPatErr) throw oPatErr;

    const { error: outErr } = await supabase.from('patient_outcomes').insert({
      patient_id: oPat.id,
      outcome: oc.outcome,
      outcome_date: outcomeDate,
      declared_by: oc.outcome === 'deceased' ? roleIds.doctor : roleIds.admin,
      confirmed_by: roleIds.admin,
      death_time: oc.outcome === 'deceased' ? `${outcomeDate}T10:30:00Z` : null,
      death_cause: oc.cause || null,
    });
    if (outErr) throw outErr;
  }

  // Pending temperature correction request
  if (correctionTargetRecordId) {
    await supabase.from('temperature_corrections').insert({
      record_id: correctionTargetRecordId,
      old_value: 36.7,
      new_value: 36.9,
      reason: 'Digital thermometer re-read from log sheet',
      requested_by: roleIds.nurse,
      status: 'pending',
    });
  }

  // Initial notifications
  await supabase.from('notifications').insert([
    {
      user_id: roleIds.doctor,
      title: 'Fever Detected',
      message: `${insertedAdmitted[1].patient_code} (Meera Nair) recorded 38.9°C today.`,
      type: 'critical',
    },
    {
      user_id: roleIds.admin,
      title: 'Death Awaiting Confirmation',
      message: `${insertedAdmitted[9].patient_code} (Suresh Menon) death declared by doctor. Awaiting admin confirmation.`,
      type: 'critical',
    },
    {
      user_id: roleIds.admin,
      title: 'Patients Eligible for Discharge',
      message: `${insertedAdmitted[3].patient_code}, ${insertedAdmitted[4].patient_code}, and ${insertedAdmitted[8].patient_code} meet the 3-day fever-free criteria.`,
      type: 'success',
    },
    {
      user_id: roleIds.nurse,
      title: 'Pending Daily Temperatures',
      message: '5 admitted patients still require today’s temperature reading.',
      type: 'warning',
    },
  ]);

  await supabase.from('audit_logs').insert({
    user_id: roleIds.admin,
    action: 'seed_facility',
    entity: 'system',
    new_value: { beds: 74, admitted: 12, waitlisted: 1, completed_outcomes: 10 },
  });

  console.log('Seed completed successfully.');
  console.log(`Demo password for all 3 accounts: ${DEMO_PASSWORD}`);
}

seedFacility().catch((err) => {
  console.error('Seed failed:', err);
  process.exit(1);
});
