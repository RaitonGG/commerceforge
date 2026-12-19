import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Wand2, Play, Pause, Film, CheckCircle2, XCircle, AlertTriangle, Copy, Trash2, RotateCcw, ArrowRight, Sparkles, Check, Plus, Minus, Upload } from 'lucide-react';
import { get, post, put, del, upload, waitJob } from '../../lib/api';
import { Button, Badge, Notice, Empty, Segmented, JobProgress, Skeleton, Status, TextField, useErrorToast, useToast, Dialog } from '../../components/ui';
import { drawFrame, preload, render, totalDuration, supportsRecording, SIZES, type CreativeLike, type BrandLike } from '../../lib/composer';
import { StageIntro } from './ProjectPage';
import { ago } from '../../lib/format';

const ASPECTS = ['9:16', '1:1', '4:5', '16:9'] as const;

export default function CreateStage({ project: p }: { project: any }) {
  const qc = useQueryClient();
  const nav = useNavigate();
  const onError = useErrorToast();
  const q = useQuery({ queryKey: ['create', p.id], queryFn: () => get(`/api/projects/${p.id}/create`), enabled: !!p.product });
  const [selected, setSelected] = useState<string | null>(null);
  const [job, setJob] = useState<any>(null);
  const refresh = () => { qc.invalidateQueries({ queryKey: ['create', p.id] }); qc.invalidateQueries({ queryKey: ['project', p.id] }); };
  const concepts = useMutation({
    mutationFn: async (count: number) => { const { jobId } = await post(`/api/projects/${p.id}/create/concepts`, { count }); return waitJob(jobId, setJob); },
    onSuccess: j => { setJob(null); refresh(); if (j.status === 'failed') onError(new Error(j.error ?? 'Generation failed')); else if (j.result?.ids?.[0]) setSelected(j.result.ids[0]); }, onError,
  });
  const stage = p.stages.find((s: any) => s.id === 'create');
  const autoRan = useRef(false);
  const buildOk = ['completed', 'approved', 'review'].includes(p.stages.find((s: any) => s.id === 'build')?.status);
  useEffect(() => { if (p.isSample && q.data && q.data.creatives.length === 0 && buildOk && !autoRan.current) { autoRan.current = true; concepts.mutate(3); } }, [q.data, p.isSample, buildOk]);
  if (!p.product) return <div className="card"><Empty title="Choose a product first" action={<Button variant="filled" onClick={() => nav(`/projects/${p.id}/discover`)}>Go to Discover</Button>}>Ad concepts are written from the product you pick in Discover.</Empty></div>;
  if (q.isLoading) return <Skeleton h={480} r={16} />;
  const d = q.data;
  const current = d.creatives.find((c: any) => c.id === selected) ?? d.creatives[0];
  const approved = d.creatives.filter((c: any) => c.status === 'approved').length;
  return (
    <div>
      <StageIntro title="Create" text="Original ad concepts written from your product and the patterns in your reference ads — never their footage, music, logos or voices. Render each to video, check it, approve it." stale={stage.stale}
        actions={<>
          <Button variant={d.creatives.length ? 'outlined' : 'filled'} icon={<Wand2 size={18} />} loading={concepts.isPending} onClick={() => concepts.mutate(3)}>{d.creatives.length ? 'Three more concepts' : 'Generate three concepts'}</Button>
          {approved > 0 && <Button variant="filled" icon={<ArrowRight size={18} />} onClick={() => nav(`/projects/${p.id}/launch`)}>Continue to Launch</Button>}
        </>} />
      {concepts.isPending && <div style={{ marginBottom: 16 }}><JobProgress job={job ?? { status: 'running', progress: 'Starting', error: null }} /></div>}
      {d.analysis && <AnalysisCard a={d.analysis} />}
      {d.creatives.length === 0 ? (
        <div className="card"><Empty icon={<Film size={28} />} title="No concepts yet" action={!concepts.isPending && <Button variant="filled" icon={<Wand2 size={18} />} onClick={() => concepts.mutate(3)}>Generate three concepts</Button>}>Each concept has a hook, scenes, captions and copy for Meta and TikTok. You can edit everything.</Empty></div>
      ) : (
        <>
          <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(180px, 1fr))', marginBottom: 20 }} role="tablist" aria-label="Concepts">
            {d.creatives.map((c: any) => (
              <button key={c.id} role="tab" aria-selected={current?.id === c.id} onClick={() => setSelected(c.id)} className="card hover-card" style={{ all: 'unset', boxSizing: 'border-box', cursor: 'pointer', border: `1px solid ${current?.id === c.id ? 'var(--primary)' : 'var(--outline-variant)'}`, boxShadow: current?.id === c.id ? 'inset 0 0 0 1px var(--primary)' : undefined, borderRadius: 16, overflow: 'hidden', background: 'var(--surface-c-lowest)' }}>
                <Still c={c.content} brand={d.brand} />
                <div style={{ padding: 12 }} className="stack sm">
                  <div className="row between"><b className="ellipsis small">{c.title}</b>{c.status !== 'draft' && <Status value={c.status} />}</div>
                  <div className="row small muted" style={{ gap: 6 }}>{c.angleLabel}{c.stale && <Badge tone="warning">Stale</Badge>}{c.rendered && <Film size={12} aria-label="Rendered" />}</div>
                </div>
              </button>
            ))}
          </div>
          {current && <Editor key={current.id + current.currentVersion} p={p} c={current} d={d} onChanged={refresh} />}
        </>
      )}
    </div>
  );
}

function AnalysisCard({ a }: { a: any }) {
  const s = a.content.summary;
  return (
    <details className="card" style={{ marginBottom: 20 }}>
      <summary style={{ cursor: 'pointer', padding: '14px 20px', font: 'var(--t-title-s)', display: 'flex', alignItems: 'center', gap: 8 }}><Sparkles size={16} aria-hidden />What the reference ads have in common{a.stale && <Badge tone="warning">Product changed</Badge>}<span className="muted small" style={{ marginLeft: 'auto', fontWeight: 400 }}>{a.generator === 'template' ? 'Rule-based analysis' : a.generator}</span></summary>
      <div className="card-body grid c3" style={{ paddingTop: 0 }}>
        <div className="stack sm"><span className="eyebrow">Format</span><span>{s.dominantFormat}{s.medianDurationS ? ` · ~${s.medianDurationS}s` : ''}</span></div>
        <div className="stack sm"><span className="eyebrow">Hooks</span><span>{s.commonHooks.join(', ') || '—'}</span></div>
        <div className="stack sm"><span className="eyebrow">Calls to action</span><span>{s.ctas.join(', ') || '—'}</span></div>
        <ul className="small" style={{ gridColumn: '1 / -1', margin: 0, paddingLeft: 18 }}>{s.takeaways.map((t: string, i: number) => <li key={i}>{t}</li>)}</ul>
      </div>
    </details>
  );
}

function Still({ c, brand }: { c: CreativeLike; brand: BrandLike | null }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    let live = true;
    preload(c).then(imgs => { if (live && ref.current) drawFrame(ref.current.getContext('2d')!, c, brand, imgs, Math.min(1.2, c.scenes[0].durationS * 0.6)); });
    return () => { live = false; };
  }, [JSON.stringify(c), brand?.name]);
  return <canvas ref={ref} width={720} height={720} style={{ width: '100%', aspectRatio: '1', display: 'block', background: 'var(--surface-c-high)' }} aria-hidden />;
}

function Player({ c, brand, aspect }: { c: CreativeLike; brand: BrandLike | null; aspect: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const [playing, setPlaying] = useState(false);
  const [t, setT] = useState(0.8);
  const images = useRef<Map<string, HTMLImageElement | null>>(new Map());
  const total = totalDuration(c);
  const [W, H] = SIZES[aspect];
  useEffect(() => { let live = true; preload(c).then(m => { if (!live) return; images.current = m; if (ref.current) drawFrame(ref.current.getContext('2d')!, c, brand, m, t); }); return () => { live = false; }; }, [JSON.stringify(c), aspect]);
  useEffect(() => {
    if (!playing) { if (ref.current) drawFrame(ref.current.getContext('2d')!, c, brand, images.current, t); return; }
    let raf = 0; const start = performance.now() - t * 1000;
    const loop = () => { const now = (performance.now() - start) / 1000; if (now >= total) { setPlaying(false); setT(total); return; } setT(now); if (ref.current) drawFrame(ref.current.getContext('2d')!, c, brand, images.current, now); raf = requestAnimationFrame(loop); };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [playing, aspect, JSON.stringify(c)]);
  useEffect(() => { if (!playing && ref.current) drawFrame(ref.current.getContext('2d')!, c, brand, images.current, t); }, [t]);
  const maxH = 560;
  return (
    <div className="stack sm">
      <div style={{ background: 'var(--surface-c-high)', borderRadius: 16, display: 'grid', placeItems: 'center', padding: 12 }}>
        <canvas ref={ref} width={W} height={H} style={{ maxHeight: maxH, maxWidth: '100%', height: 'auto', width: 'auto', borderRadius: 10, boxShadow: 'var(--shadow-2)' }} aria-label={`Preview of ${c.title}`} />
      </div>
      <div className="row">
        <Button variant="tonal" aria-label={playing ? 'Pause preview' : 'Play preview'} icon={playing ? <Pause size={18} /> : <Play size={18} />} onClick={() => { if (!playing && t >= total) setT(0); setPlaying(x => !x); }} />
        <input type="range" className="range grow" min={0} max={total} step={0.05} value={t} onChange={e => { setPlaying(false); setT(Number(e.target.value)); }} aria-label="Scrub preview" />
        <span className="small muted num" style={{ width: 70, textAlign: 'right' }}>{t.toFixed(1)} / {total.toFixed(1)}s</span>
      </div>
    </div>
  );
}

function Editor({ p, c, d, onChanged }: { p: any; c: any; d: any; onChanged: () => void }) {
  const [x, setX] = useState<any>(() => structuredClone(c.content));
  const [rendering, setRendering] = useState<number | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const abort = useRef<AbortController | null>(null);
  const toast = useToast();
  const onError = useErrorToast();
  const dirty = JSON.stringify(x) !== JSON.stringify(c.content);
  const save = useMutation({ mutationFn: () => put(`/api/projects/${p.id}/create/${c.id}`, { content: x, note: 'Edited' }), onSuccess: () => { onChanged(); toast({ text: c.status === 'approved' ? 'Saved as a new draft version. The approved version is kept.' : 'Saved' }); }, onError });
  const regen = useMutation({ mutationFn: (part: string) => post(`/api/projects/${p.id}/create/${c.id}/regenerate`, { part }), onSuccess: onChanged, onError });
  const status = useMutation({ mutationFn: (s: string) => post(`/api/projects/${p.id}/create/${c.id}/status`, { status: s }), onSuccess: onChanged, onError });
  const dup = useMutation({ mutationFn: () => post(`/api/projects/${p.id}/create/${c.id}/duplicate`), onSuccess: onChanged, onError });
  const remove = useMutation({ mutationFn: () => del(`/api/projects/${p.id}/create/${c.id}`), onSuccess: onChanged, onError });
  const restore = useMutation({ mutationFn: (version: number) => post(`/api/projects/${p.id}/create/${c.id}/restore`, { version }), onSuccess: onChanged, onError });
  const set = (k: string, v: any) => setX((o: any) => ({ ...o, [k]: v }));
  const setScene = (i: number, k: string, v: any) => setX((o: any) => ({ ...o, scenes: o.scenes.map((s: any, j: number) => j === i ? { ...s, [k]: v } : s) }));
  const doRender = async () => {
    if (dirty) { toast({ text: 'Save your edits first, so the video matches the saved version.' }); return; }
    abort.current = new AbortController();
    try {
      setRendering(0);
      const blob = await render(x, d.brand, x.aspect, setRendering, abort.current.signal);
      const total = totalDuration(x);
      await upload(`/api/assets?${new URLSearchParams({ projectId: p.id, kind: 'creative_video', name: `${x.title} ${x.aspect.replace(':', 'x')}.${blob.type === 'video/mp4' ? 'mp4' : 'webm'}`, origin: 'generated_in_app', license: 'Rendered in CommerceForge from your project images', creativeId: c.id, version: String(c.currentVersion), aspect: x.aspect, durationS: total.toFixed(2) })}`, blob, blob.type || 'video/webm');
      toast({ text: `Rendered ${x.aspect} video (${(blob.size / 1e6).toFixed(1)} MB)` });
      onChanged();
    } catch (e) { if ((e as Error).name !== 'AbortError') onError(e); }
    finally { setRendering(null); }
  };
  const blocking = c.qa.filter((q: any) => !q.ok && q.severity === 'block');
  return (
    <div className="split">
      <div className="stack lg">
        <section className="card">
          <div className="card-head">
            <div className="row wrap" style={{ gap: 10, minWidth: 0 }}><h3>{c.title}</h3><Badge tone="outline">{c.angleLabel}</Badge><span className="small muted">v{c.currentVersion}{c.approvedVersion && c.approvedVersion !== c.currentVersion ? ` · v${c.approvedVersion} approved` : ''} · {c.generator === 'template' ? 'Template (no AI)' : c.generator}</span></div>
            <div className="row"><Button size="sm" variant="text" icon={<Copy size={14} />} onClick={() => dup.mutate()}>Duplicate</Button><Button size="sm" variant="text" icon={<Trash2 size={14} />} onClick={() => setConfirmDelete(true)}>Delete</Button></div>
          </div>
          <div className="card-body stack lg">
            <div className="row wrap between">
              <Segmented label="Aspect ratio" value={x.aspect} onChange={v => set('aspect', v)} options={ASPECTS.map(a => ({ value: a, label: a }))} />
              <select className="select sm" style={{ width: 'auto' }} aria-label="Caption style" value={x.captionStyle} onChange={e => set('captionStyle', e.target.value)}><option value="bold_center">Bold centre captions</option><option value="lower_third">Lower-third captions</option><option value="karaoke">Word-by-word captions</option></select>
            </div>
            <Player c={x} brand={d.brand} aspect={x.aspect} />
            {rendering !== null ? (
              <div className="stack sm"><div className="row small"><Film size={14} />Recording {Math.round(rendering * 100)}% — keep this tab visible<Button size="sm" variant="text" onClick={() => abort.current?.abort()}>Cancel</Button></div><div className="progress"><i style={{ width: `${rendering * 100}%` }} /></div></div>
            ) : supportsRecording() ? (
              <div className="row wrap"><Button variant="tonal" icon={<Film size={18} />} onClick={doRender}>Render {x.aspect} video</Button>{c.rendered && <a className="btn text sm" href={`/api/assets/${c.rendered.assetId}/file?download=1`}>Download last render ({c.rendered.aspect}, {Number(c.rendered.durationS).toFixed(1)}s)</a>}</div>
            ) : <Notice tone="info">This browser cannot record canvas video. Use a recent Chrome, Edge or Firefox to render; the preview still works.</Notice>}
          </div>
        </section>
        <section className="card">
          <div className="card-head"><h3>Scenes</h3><div className="row"><Button size="sm" variant="text" loading={regen.isPending && regen.variables === 'scenes'} onClick={() => regen.mutate('scenes')}>Regenerate scenes</Button></div></div>
          <div className="card-body stack">
            {x.scenes.map((s: any, i: number) => (
              <div key={i} className="card flat" style={{ padding: 14 }}>
                <div className="row top wrap" style={{ gap: 12 }}>
                  <div className="stack sm" style={{ width: 92 }}>
                    <span className="eyebrow">Scene {i + 1}</span>
                    <div className="row" style={{ gap: 4 }}><Button size="sm" variant="text" aria-label="Shorter" icon={<Minus size={14} />} onClick={() => setScene(i, 'durationS', Math.max(0.5, +(s.durationS - 0.5).toFixed(1)))} /><span className="num small">{s.durationS}s</span><Button size="sm" variant="text" aria-label="Longer" icon={<Plus size={14} />} onClick={() => setScene(i, 'durationS', Math.min(20, +(s.durationS + 0.5).toFixed(1)))} /></div>
                  </div>
                  <div className="grow stack sm" style={{ minWidth: 220 }}>
                    <TextField label="On-screen text" value={s.onScreenText} maxLength={90} onChange={e => setScene(i, 'onScreenText', e.target.value)} />
                    <TextField label="Voiceover line (for your own recording)" value={s.voiceover} maxLength={300} onChange={e => setScene(i, 'voiceover', e.target.value)} />
                    <div className="row wrap" style={{ gap: 8 }}>
                      <select className="select sm" style={{ width: 'auto', maxWidth: 260 }} aria-label="Image" value={s.image ?? ''} onChange={e => setScene(i, 'image', e.target.value || null)}>
                        <option value="">No image (brand card)</option>
                        {d.images.map((u: string, k: number) => <option key={u} value={u}>Image {k + 1} — {d.imageOrigins[u]?.split(' — ')[0] ?? 'unknown origin'}</option>)}
                      </select>
                      <select className="select sm" style={{ width: 'auto' }} aria-label="Motion" value={s.motion} onChange={e => setScene(i, 'motion', e.target.value)}>{['zoom_in', 'zoom_out', 'pan_left', 'pan_right', 'still'].map(m => <option key={m} value={m}>{m.replace('_', ' ')}</option>)}</select>
                    </div>
                  </div>
                </div>
              </div>
            ))}
            <UploadImage projectId={p.id} onDone={onChanged} />
          </div>
        </section>
        <section className="card">
          <div className="card-head"><h3>Copy</h3><div className="row"><Button size="sm" variant="text" onClick={() => regen.mutate('hook')}>New hook</Button><Button size="sm" variant="text" onClick={() => regen.mutate('copy')}>New copy</Button></div></div>
          <div className="card-body stack">
            <TextField label="Hook" value={x.hook} maxLength={120} onChange={e => set('hook', e.target.value)} />
            <div className="grid c2">
              <TextField label={`Meta headline (${x.platformCopy.meta.headline.length}/40)`} value={x.platformCopy.meta.headline} maxLength={40} onChange={e => set('platformCopy', { ...x.platformCopy, meta: { ...x.platformCopy.meta, headline: e.target.value } })} />
              <TextField label="End-card headline" value={x.headline} maxLength={60} onChange={e => set('headline', e.target.value)} />
            </div>
            <div className="field"><label htmlFor="cr-pt">Meta primary text</label><textarea id="cr-pt" className="textarea" rows={3} maxLength={500} value={x.platformCopy.meta.primaryText} onChange={e => set('platformCopy', { ...x.platformCopy, meta: { ...x.platformCopy.meta, primaryText: e.target.value } })} /></div>
            <TextField label={`TikTok ad text (${x.platformCopy.tiktok.adText.length}/100)`} value={x.platformCopy.tiktok.adText} maxLength={100} onChange={e => set('platformCopy', { ...x.platformCopy, tiktok: { adText: e.target.value } })} />
            <p className="small muted" style={{ margin: 0 }}>{x.rationale}</p>
          </div>
        </section>
      </div>
      <aside className="stack" style={{ position: 'sticky', top: 16 }}>
        <section className="card">
          <div className="card-head"><h3>Checks before approval</h3>{blocking.length ? <Badge tone="error">{blocking.length} to fix</Badge> : <Badge tone="success">Ready</Badge>}</div>
          <div className="card-body">
            <ul className="checklist">
              {c.qa.map((q: any) => (
                <li key={q.id}>{q.ok ? <CheckCircle2 size={18} className="qa-ok" aria-label="Passed" /> : q.severity === 'block' ? <XCircle size={18} className="qa-block" aria-label="Must fix" /> : <AlertTriangle size={18} className="qa-warn" aria-label="Warning" />}
                  <div><div style={{ font: 'var(--t-label-l)' }}>{q.label}</div><div className="small muted">{q.detail}</div></div></li>
              ))}
            </ul>
          </div>
        </section>
        {dirty && <Notice tone="info" action={<Button size="sm" variant="filled" loading={save.isPending} onClick={() => save.mutate()}>Save</Button>}>Unsaved edits{c.status === 'approved' ? ' — saving creates a new draft version; the approved one is kept.' : '.'}</Notice>}
        {c.status === 'approved' && c.approvedVersion === c.currentVersion ? (
          <div className="stack sm"><Notice tone="success" title="Approved.">This version is available in Launch.</Notice><Button variant="text" onClick={() => status.mutate('draft')}>Withdraw approval</Button></div>
        ) : (
          <div className="row wrap">
            <Button variant="filled" icon={<Check size={18} />} disabled={dirty || blocking.length > 0} loading={status.isPending} onClick={() => status.mutate('approved')}>Approve v{c.currentVersion}</Button>
            {c.status !== 'rejected' && <Button variant="text" onClick={() => status.mutate('rejected')}>Reject</Button>}
          </div>
        )}
        <section className="card">
          <div className="card-head"><h3>Versions</h3></div>
          <div className="list" style={{ maxHeight: 240, overflow: 'auto' }}>{c.versions.map((v: any) => <div key={v.version} className="list-item" style={{ minHeight: 44 }}><div className="grow small"><b>v{v.version}</b> <span className="muted">{v.note} · {ago(v.created_at)}</span></div>{v.version !== c.currentVersion && <Button size="sm" variant="text" icon={<RotateCcw size={14} />} onClick={() => restore.mutate(v.version)}>Restore</Button>}</div>)}</div>
        </section>
      </aside>
      {confirmDelete && <Dialog title="Delete this concept?" onClose={() => setConfirmDelete(false)} actions={<><Button variant="text" onClick={() => setConfirmDelete(false)}>Cancel</Button><Button variant="danger" loading={remove.isPending} onClick={() => remove.mutate()}>Delete</Button></>}><p style={{ margin: 0 }}>Removes “{c.title}” and its versions. Campaigns that use it block deletion.</p></Dialog>}
    </div>
  );
}

function UploadImage({ projectId, onDone }: { projectId: string; onDone: () => void }) {
  const [file, setFile] = useState<File | null>(null);
  const [rights, setRights] = useState<'uploaded_owned' | 'uploaded_licensed'>('uploaded_owned');
  const [license, setLicense] = useState('');
  const onError = useErrorToast();
  const m = useMutation({
    mutationFn: () => upload(`/api/assets?${new URLSearchParams({ projectId, kind: 'product_image', name: file!.name, origin: rights, license: license || (rights === 'uploaded_owned' ? 'Created by me' : 'Licensed') })}`, file!),
    onSuccess: () => { setFile(null); setLicense(''); onDone(); }, onError,
  });
  return (
    <div className="row wrap" style={{ gap: 8, paddingTop: 4 }}>
      <label className="btn outlined sm" style={{ cursor: 'pointer' }}><Upload size={14} />{file ? file.name : 'Add your own image'}<input type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" onChange={e => setFile(e.target.files?.[0] ?? null)} /></label>
      {file && <>
        <select className="select sm" style={{ width: 'auto' }} aria-label="Rights" value={rights} onChange={e => setRights(e.target.value as typeof rights)}><option value="uploaded_owned">I created this</option><option value="uploaded_licensed">I have a licence</option></select>
        <input className="input sm" style={{ width: 200 }} placeholder="Licence or source note" aria-label="Licence note" value={license} onChange={e => setLicense(e.target.value)} />
        <Button size="sm" variant="tonal" loading={m.isPending} onClick={() => m.mutate()}>Upload</Button>
      </>}
    </div>
  );
}
