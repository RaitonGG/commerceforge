import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Images, Film, Trash2, Download, Upload, Sparkles } from 'lucide-react';
import { get, del, upload, post } from '../lib/api';
import { useCredits, euros } from '../components/credits';
import { PageHead } from '../components/Shell';
import { Button, Badge, Empty, PageLoading, ErrorState, Segmented, Dialog, TextField, useErrorToast, Notice } from '../components/ui';
import { ago } from '../lib/format';

export default function Assets() {
  const [kind, setKind] = useState<'all' | 'product_image' | 'creative_video' | 'brand_asset'>('all');
  const [uploading, setUploading] = useState(false);
  const [generating, setGenerating] = useState(false);
  const credits = useCredits();
  const qc = useQueryClient();
  const onError = useErrorToast();
  const q = useQuery({ queryKey: ['assets', kind], queryFn: () => get(`/api/assets${kind === 'all' ? '' : `?kind=${kind}`}`) });
  const remove = useMutation({ mutationFn: (id: string) => del(`/api/assets/${id}`), onSuccess: () => qc.invalidateQueries({ queryKey: ['assets'] }), onError });
  return (
    <>
      <PageHead title="Asset library" sub="Every file with where it came from and the rights you recorded. Reference ads from other advertisers are never stored here as reusable media." actions={<>{credits.data?.available && <Button variant="tonal" icon={<Sparkles size={18} />} onClick={() => setGenerating(true)}>Generate image</Button>}<Button variant="filled" icon={<Upload size={18} />} onClick={() => setUploading(true)}>Upload</Button></>} />
      {generating && <GenerateImage onClose={() => setGenerating(false)} />}
      <div style={{ marginBottom: 16 }}><Segmented label="Type" value={kind} onChange={setKind} options={[{ value: 'all', label: 'All' }, { value: 'product_image', label: 'Images' }, { value: 'creative_video', label: 'Videos' }, { value: 'brand_asset', label: 'Brand' }]} /></div>
      {q.isLoading ? <PageLoading /> : q.error ? <ErrorState error={q.error} /> : (() => {
        const items = [...q.data.files, ...(kind === 'all' || kind === 'product_image' ? q.data.linked : [])];
        if (!items.length) return <div className="card"><Empty icon={<Images size={28} />} title="No assets yet">Upload product photos you have rights to, or render videos in a project’s Create stage.</Empty></div>;
        return (
          <div className="grid auto-s">
            {items.map((a: any) => (
              <article key={a.id} className="card" style={{ overflow: 'hidden' }}>
                <div className="media ratio-1" style={{ borderRadius: 0 }}>
                  {a.mime?.startsWith('video/') ? <video src={a.url} muted playsInline preload="metadata" controls style={{ background: '#000' }} /> : <img src={a.url} alt={a.name} loading="lazy" />}
                  <div className="overlay">{a.mime?.startsWith('video/') && <Badge><Film size={10} />Video</Badge>}{a.origin === 'sample' && <Badge tone="sample">Sample data</Badge>}</div>
                </div>
                <div className="card-body stack sm" style={{ padding: 12 }}>
                  <b className="small ellipsis" title={a.name}>{a.name}</b>
                  <span className="small muted">{a.originLabel}</span>
                  <span className="small muted clamp2" title={a.license}>{a.license}</span>
                  <div className="row between small"><span className="muted ellipsis">{a.projectName ? <Link to={`/projects/${a.projectId}`}>{a.projectName}</Link> : 'Workspace'}{a.createdAt ? ` · ${ago(a.createdAt)}` : ''}</span>
                    {!a.id.startsWith('offer:') && <span className="row" style={{ gap: 0 }}><a className="btn text sm icon" href={`${a.url}?download=1`} aria-label={`Download ${a.name}`}><Download size={16} /></a><Button size="sm" variant="text" aria-label={`Delete ${a.name}`} icon={<Trash2 size={16} />} onClick={() => remove.mutate(a.id)} /></span>}</div>
                </div>
              </article>
            ))}
          </div>
        );
      })()}
      {uploading && <UploadDialog onClose={() => setUploading(false)} />}
    </>
  );
}

function UploadDialog({ onClose }: { onClose: () => void }) {
  const [file, setFile] = useState<File | null>(null);
  const [kind, setKind] = useState('product_image');
  const [origin, setOrigin] = useState('uploaded_owned');
  const [license, setLicense] = useState('');
  const [projectId, setProjectId] = useState('');
  const projects = useQuery({ queryKey: ['projects', 'active'], queryFn: () => get('/api/projects?status=active') });
  const qc = useQueryClient();
  const onError = useErrorToast();
  const m = useMutation({ mutationFn: () => upload(`/api/assets?${new URLSearchParams({ kind, origin, name: file!.name, license: license || 'Created by me', ...(projectId ? { projectId } : {}) })}`, file!), onSuccess: () => { qc.invalidateQueries({ queryKey: ['assets'] }); onClose(); }, onError });
  return (
    <Dialog title="Upload a file" onClose={onClose} actions={<><Button variant="text" onClick={onClose}>Cancel</Button><Button variant="filled" disabled={!file || license.trim().length < 2} loading={m.isPending} onClick={() => m.mutate()}>Upload</Button></>}>
      <div className="stack">
        <label className="btn outlined" style={{ cursor: 'pointer', alignSelf: 'flex-start' }}><Upload size={16} />{file ? file.name : 'Choose a file'}<input type="file" className="sr-only" accept="image/png,image/jpeg,image/webp,image/gif,video/webm,video/mp4" onChange={e => setFile(e.target.files?.[0] ?? null)} /></label>
        <div className="grid c2">
          <div className="field"><label htmlFor="up-kind">Type</label><select id="up-kind" className="select" value={kind} onChange={e => setKind(e.target.value)}><option value="product_image">Product image</option><option value="brand_asset">Brand asset</option><option value="other">Other</option></select></div>
          <div className="field"><label htmlFor="up-proj">Project</label><select id="up-proj" className="select" value={projectId} onChange={e => setProjectId(e.target.value)}><option value="">None</option>{(projects.data ?? []).filter((p: any) => !p.isSample).map((p: any) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></div>
        </div>
        <div className="field"><label htmlFor="up-origin">Rights</label><select id="up-origin" className="select" value={origin} onChange={e => setOrigin(e.target.value)}><option value="uploaded_owned">I created this</option><option value="uploaded_licensed">I licensed this</option><option value="supplier_provided">Provided by my supplier, with permission</option></select></div>
        <TextField label="Licence or source note" value={license} onChange={e => setLicense(e.target.value)} placeholder="e.g. Shot by me, March 2027" />
        <Notice tone="neutral">Only upload media you have the right to use in ads. Files are checked by content, not by name; SVG is not accepted.</Notice>
      </div>
    </Dialog>
  );
}

/** A product scene from a description, made with CommerceForge AI and saved here. */
function GenerateImage({ onClose }: { onClose: () => void }) {
  const [prompt, setPrompt] = useState('');
  const qc = useQueryClient();
  const onError = useErrorToast();
  const credits = useCredits();
  const m = useMutation({ mutationFn: () => post('/api/assets/generate-image', { prompt }), onSuccess: () => { qc.invalidateQueries({ queryKey: ['assets'] }); qc.invalidateQueries({ queryKey: ['credits'] }); onClose(); }, onError });
  return (
    <Dialog title="Generate a product image" onClose={onClose} actions={<><Button variant="text" onClick={onClose}>Cancel</Button><Button variant="filled" icon={<Sparkles size={16} />} loading={m.isPending} disabled={prompt.trim().length < 8} onClick={() => m.mutate()}>Generate</Button></>}>
      <div className="stack">
        <div className="field"><label htmlFor="gen-prompt">Describe the image</label>
          <textarea id="gen-prompt" className="textarea" rows={4} maxLength={2000} value={prompt} onChange={e => setPrompt(e.target.value)} placeholder="A white bladeless neck fan on a wooden desk next to a laptop, soft morning light, product photo" /></div>
        <span className="small muted">Saved to your asset library. Don't ask for other brands' logos or real people.{credits.data?.enforced ? ` Uses about €0.05 of credits; you have ${euros(credits.data.totalMicro)}.` : ''}</span>
      </div>
    </Dialog>
  );
}
