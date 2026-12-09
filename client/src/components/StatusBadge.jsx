import React from 'react';

export function StatusBadge({ type = 'gray', children }) {
  return <span className={`badge badge-${type}`}>{children}</span>;
}

export function TemperatureBadge({ record }) {
  if (!record) return <StatusBadge type="amber">Pending</StatusBadge>;
  if (record.status === 'not_measured') {
    return <StatusBadge type="gray">Not measured</StatusBadge>;
  }
  const val = Number(record.temperature);
  if (val >= 38.0) {
    return <StatusBadge type="red">{val.toFixed(1)}°C (Fever)</StatusBadge>;
  }
  return <StatusBadge type="green">{val.toFixed(1)}°C</StatusBadge>;
}
