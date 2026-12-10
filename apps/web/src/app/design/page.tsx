import { notFound } from 'next/navigation';
import { DesignGallery } from '@/components/design-gallery';

export const metadata = { title: 'Design system' };

/** Component gallery for development and visual/accessibility review. Not served in production. */
export default function DesignPage() {
  if (process.env.NODE_ENV === 'production' && process.env.LUMEN_DESIGN_GALLERY !== 'true') notFound();
  return <DesignGallery />;
}
