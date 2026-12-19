import { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { PageHead } from '../components/Shell';
import { DiscoverBrowser, type Group } from '../components/discover';
import { NewProjectDialog, KnownProductDialog } from './Projects';
import { post } from '../lib/api';
import { useErrorToast, Button } from '../components/ui';

export default function DiscoverPage() {
  const [group, setGroup] = useState<Group | null>(null);
  const [known, setKnown] = useState(false);
  const [params] = useSearchParams();
  const starting = params.get('new') === '1';
  const nav = useNavigate();
  const qc = useQueryClient();
  const onError = useErrorToast();
  const use = async (g: Group) => {
    if (!g.isSample) return setGroup(g);
    try {
      // Sample groups go into the isolated sample project, never a real one.
      const p = await post('/api/onboarding/sample');
      await post(`/api/projects/${p.id}/select-group`, { groupId: g.id });
      qc.invalidateQueries();
      nav(`/projects/${p.id}/source`);
    } catch (e) { onError(e); }
  };
  return (
    <>
      <PageHead title={starting ? 'Find a product' : 'Discover'}
        sub={starting ? 'Search the ad libraries for products that are selling, then pick one: the project is created from it.' : 'Ads from the libraries you connect, grouped into products and scored from what the source reports. Missing numbers stay missing.'}
        actions={<Button variant="outlined" onClick={() => setKnown(true)}>I already know my product</Button>} />
      <DiscoverBrowser onUseGroup={use} useLabel="Start a project" searchOpen={starting} onEnterProduct={() => setKnown(true)} />
      {known && <KnownProductDialog onClose={() => setKnown(false)} />}
      {group && <NewProjectDialog fromGroup={{ id: group.id, name: group.name }} onClose={() => setGroup(null)} />}
    </>
  );
}
