import { listWidgets } from '@finapp/widgets';
import { illustrationScenes } from '@finapp/ui/illustrations/scenes';
import { BLOCKS } from '@/lib/blocks';
import { CATALOG } from '@/lib/catalog';
import { FINAPP_ICONS } from '@/lib/icons';
import { OverviewShowcase } from '@/components/overview/overview-showcase';

export default function OverviewPage() {
  return (
    <OverviewShowcase
      counts={{
        components: CATALOG.filter((entry) => entry.kind === 'component').length,
        charts: CATALOG.filter((entry) => entry.kind === 'chart').length,
        blocks: BLOCKS.length,
        widgets: listWidgets().length,
        icons: FINAPP_ICONS.length,
        illustrations: Object.keys(illustrationScenes).length,
      }}
    />
  );
}
