// Shared model-car helpers for the garage (components/library/LibraryPage.astro)
// and the "see it in the garage" block on ownership posts (layouts/PostLayout.astro).
import { withBase, withoutBase } from './paths';

// Card widths in the model-car grid: 2 columns up to 900px (16px or 24px page
// gutters, 20px gap), then 3 columns inside the 1080px page (24px gutters, 20px gaps).
export const CAR_IMAGE_SIZES =
  '(max-width: 600px) calc(50vw - 26px), (max-width: 900px) calc(50vw - 34px), (max-width: 1080px) calc(33.33vw - 30px), 331px';

export type CarVariants = {
  source: string;
  images: { width: number; height: number; url: string }[];
};

// The 480/800 px variants when they belong to the current displayImage,
// otherwise the full-size displayImage alone.
export const carImage = (
  car: { displayImage?: string; displayImageVariants?: CarVariants },
  sizes: string = CAR_IMAGE_SIZES
) => {
  const variants =
    car.displayImageVariants?.source === car.displayImage ? car.displayImageVariants : undefined;
  if (!car.displayImage) return null;
  if (!variants) return { src: car.displayImage, width: 1200, height: 800 };
  const largest = variants.images[variants.images.length - 1];
  return {
    src: largest.url,
    srcset: variants.images.map((image) => `${image.url} ${image.width}w`).join(', '),
    sizes,
    width: largest.width,
    height: largest.height,
  };
};

// Fragment id of a car's card on the full cars page: car-<id lowercased>.
export const carAnchorId = (id: string) =>
  `car-${id
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/^-+|-+$/g, '')}`;

export const carGarageHref = (id: string) => withBase(`/library/cars/#${carAnchorId(id)}`);

// A site path with the base stripped and exactly one leading and trailing
// slash, so ownershipPost values and page URLs compare reliably.
export const normalizePostPath = (path: string) => {
  const bare = withoutBase(path.split(/[?#]/)[0]).replace(/^\/+|\/+$/g, '');
  return bare ? `/${bare}/` : '/';
};
