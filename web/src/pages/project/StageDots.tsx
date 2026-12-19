export function StageDots({ stages }: { stages: { id: string; label: string; status: string; stale: string[] }[] }) {
  return (
    <div className="row" style={{ gap: 4 }} aria-label={stages.map(s => `${s.label}: ${s.status.replace('_', ' ')}${s.stale.length ? ', stale' : ''}`).join('; ')}>
      {stages.map(s => {
        const done = s.status === 'completed' || s.status === 'approved';
        const active = ['review', 'needs_input', 'processing', 'ready'].includes(s.status);
        const bad = s.status === 'failed';
        return <span key={s.id} title={`${s.label}: ${s.status.replace('_', ' ')}`} style={{ flex: 1, height: 4, borderRadius: 2, background: bad ? 'var(--error)' : s.stale.length ? 'var(--warning)' : done ? 'var(--primary)' : active ? 'color-mix(in srgb, var(--primary) 35%, var(--surface-c-highest))' : 'var(--surface-c-highest)' }} />;
      })}
    </div>
  );
}
