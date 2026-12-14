import { env } from '$env/dynamic/private';
import { db } from '$lib/db';
import { appAdmin } from './shopify/appAdmin';
import { createStagedUpload, uploadToStagedTarget, createFileAndWait } from './shopify/files';
import { generateImage, type ImageModel, type ImageSize } from './gemini';

export type AntlerCount = 'one' | 'pair' | 'set';
export type Subject = 'antler' | 'chew';

// What the studio page needs to know about a generated image (never the bytes)
export const GENERATED_SELECT = {
  id: true,
  presetName: true,
  model: true,
  imageSize: true,
  sourceMediaIds: true,
  status: true,
  creativeId: true,
  shopifyMediaId: true,
  parentId: true,
  instruction: true,
  createdAt: true
} as const;

// Generations kept coming out cleaner than the real antler: small cracks, chew marks and
// dirt quietly vanished. Buyers get the antler in the listing photos, so flaws have to carry over.
const WEAR = `This is a natural shed antler and must look exactly as worn as it does in the photo. Carry over every flaw where it sits on the real antler: hairline cracks, chips, chew marks, dirt, staining, sun bleaching and rough or porous patches. Do not clean, smooth, polish, whiten or repair it, and do not add or exaggerate any damage either. It should look neither nicer nor rougher than the reference.`;

// The rules every scene shares. In the first test the model reshaped antlers it had to
// re-pose (stood one upright on a shelf) and added/dropped antlers from pairs, so the
// pose is locked and the count is spelled out.
const FIDELITY = `Use the reference photo as the only source for the antler. Reproduce {antlers} exactly as photographed: the same silhouette, the same number, length and curvature of every tine, the same burr at the base, and the same colour, texture, cracks, chips and staining.

${WEAR}

Keep the antler in the same pose as in the photo, resting on the new surface the same way: if it stands upright in the photo it stands upright here, if it lies flat it lies flat. Do not lay it down, stand it up, flip it or show its other side. Do not add, remove, duplicate, mirror or reshape any antler or tine. Keep a realistic real-world scale.`;

const FINISH = `Photorealistic lifestyle product photo. Natural light that matches the scene, physically correct contact shadows where the antler touches the surface, gentle depth of field. No people, no hands, no text, no logos, no watermarks. The antler is the clear subject of the frame.`;

function scene(text: string) {
  return `Create a new photograph of the antler from the reference photo ${text}\n\n${FIDELITY}\n\n${FINISH}`;
}

// Room scenes say what a lived-in home looks like and what to leave out, or they come back
// as showroom sets with a linen runner under the antler. No scene says "lying": a
// self-standing antler got laid flat and came out a different shape.
const BUILT_IN = [
  {
    name: 'Kitchen table',
    description: 'Bare wood table in a lived-in farmhouse kitchen, plain daylight',
    prompt: scene('resting directly on the bare wood of a worn farmhouse kitchen table, in the same pose as in the reference photo. Nothing under or beside the antler: no cloth, runner, napkin or towel. Behind it, an ordinary lived-in kitchen in plain window daylight, slightly soft but clearly recognisable: wooden chairs, cream painted cabinets, a sink under a window, a kettle on the stove, a bowl of apples further down the table. A real family kitchen, not a showroom or designer interior.')
  },
  {
    name: 'Living room coffee table',
    description: 'Bare wood coffee table in an ordinary, lived-in living room',
    prompt: scene('resting directly on the bare top of a wooden coffee table, in the same pose as in the reference photo. Nothing under or beside the antler: no cloth, runner or tray. Behind it, an ordinary lived-in living room in plain window daylight, slightly soft but clearly recognisable: a fabric sofa with a throw left over one arm, a lamp, a bookshelf, and a TV remote and a mug further along the table. A real home, not a showroom or designer interior, and no kitchen in view.')
  },
  {
    name: 'Floating shelf',
    description: 'Single wood shelf on a plain white wall, a few everyday things beside it',
    prompt: scene('resting on a single floating wooden shelf mounted on a plain white painted wall, in the same pose as in the reference photo, photographed from a few steps back with empty white wall around the shelf. Nothing else on the wall and no furniture below. To either side of the antler, not touching it, a few everyday things: some paperbacks leaning together, a small potted plant, a candle in a jar. Soft daylight from one side. A shelf in a real home, not a styled catalogue shot.')
  },
  {
    name: 'Cabin coffee table',
    description: 'Log walls, leather chair and wool throw, cozy lamp light',
    prompt: scene('resting on a weathered log cabin coffee table. Knotty pine log walls behind, a leather armchair with a wool throw softly out of focus, warm lamp light.')
  },
  {
    name: 'Christmas tablescape',
    description: 'Evergreen garland, pinecones and warm string lights',
    prompt: scene('as the centrepiece of a holiday table: resting on a dark wood table among fresh evergreen garland and pinecones, with warm string lights softly blurred behind. Festive but understated.')
  },
  {
    name: 'Snowy window & books',
    description: 'Coffee table by a snowy window, a stack of hardcover books',
    prompt: scene('resting on a stack of two or three hardcover books on a coffee table, with a large window behind showing snow-covered evergreens. Bright, soft winter daylight, calm modern-rustic living room.')
  },
  {
    name: 'Stone mantel',
    description: 'On a stone fireplace mantel, candle and warm evening light',
    prompt: scene('resting on a natural stone fireplace mantel in a cozy living room. A lit candle softly out of focus nearby, warm evening light.')
  },
  {
    name: 'Clean studio',
    description: 'Seamless off-white backdrop, soft shadow, for listings',
    prompt: scene('on a seamless warm off-white studio backdrop, lit with large soft lights from above and the side, a soft natural shadow under it. Simple, clean e-commerce product shot with nothing else in frame.')
  }
];

// Dog chews are cut pieces, not whole sheds, and they're sold by size. The listing photos are
// mostly piles on a table, often with price stickers and a tape measure, so those get ignored.
const CHEW_FIDELITY = `Use the reference photo as the only source for the chews. Reproduce {chews} exactly as photographed: the same shapes and cut style, the same lengths and thickness, the same saw-cut ends and exposed marrow, and the same colour, texture, cracks and staining.

What this listing sells: {chew}

${WEAR}

Keep their real-world size. Next to the dog and everything else in the scene they must look exactly as big as they really are: never enlarged into props, never shrunk into toys. Do not add, remove, duplicate or reshape any piece, and do not cut new pieces from them. Ignore everything in the reference photo that isn't a chew: price stickers, numbers, labels, tape measures, hands and the backdrop.`;

const CHEW_FINISH = `Photorealistic lifestyle photo for a pet shop listing. Natural light that matches the scene, physically correct contact shadows, gentle depth of field. No people, no hands, no text, no logos, no price tags, no watermarks. The chews are the clear subject of the frame. Any dog is a healthy, calm, real-looking dog that never covers most of a chew.`;

function chewScene(text: string) {
  return `Create a new photograph of the antler dog chews from the reference photo ${text}\n\n${CHEW_FIDELITY}\n\n${CHEW_FINISH}`;
}

// Touch-ups of the existing listing photos: same table, same pile, same angle. The originals
// sit on a wood table in front of a wrinkled bedsheet with uneven light, so that's what gets fixed.
export const RETOUCH_LEAD = 'Retouch the first reference photo';

function chewRefine(tape: string) {
  return `${RETOUCH_LEAD} into a cleaner version of the same listing photo. It must read as the same photo, taken again by a better photographer a moment later, not as a new scene.

Keep exactly as it is: the camera angle, height and framing, the wooden table with its grain and colour, and {chews} in the same positions, the same arrangement and the same pose, touching or overlapping each other the same way. Do not zoom in or out, crop, tilt or recompose. Every piece in the photo stays in frame, including pieces cut off at the edges, and is cut off the same way.

What this listing sells: {chew}

Improve only these things:
- The backdrop: if wrinkled fabric shows behind the table, it becomes a smooth, evenly lit plain off-white backdrop with no folds, creases or seams. If the photo shows only the table, do not add a backdrop or anything else.
- The light: soft and even across the table, gentle natural shadows under the chews, no harsh glare and no blown-out highlights.
- The colour: neutral white balance, true-to-life antler and wood colours, not oversaturated or orange.
- The focus: every chew sharp.
- Clean-up: remove price stickers, handwritten numbers, dust and any stray clutter on the table.
- ${tape}

Reproduce every chew exactly as photographed: the same shapes, cut style, lengths and thickness, the same saw-cut ends and exposed marrow, and the same colour, texture, cracks and staining. Do not add, remove, duplicate, move or reshape any piece.

${WEAR}

Photorealistic. No people, no hands, no text, no logos, no watermarks.`;
}

const BUILT_IN_CHEWS = [
  {
    name: 'Refined listing photo',
    description: 'Same table and pile, smooth backdrop, even light, tape measure kept',
    prompt: chewRefine('The tape measure: if there is one, keep it exactly where it is, at the same length, with its markings and numbers unchanged and readable. It shows buyers the real size.')
  },
  {
    name: 'Refined, no tape measure',
    description: 'Same as refined, with the tape measure taken out',
    prompt: chewRefine('The tape measure: remove it and fill in the wood table where it was. Every chew stays exactly where and how it lies, without turning, moving or shortening any piece. If the tape lay across a chew, rebuild only the hidden part of that chew so it matches its visible parts.')
  },
  {
    name: 'Dog with a chew',
    description: 'A dog sized to the chew, gnawing one end on a living room rug',
    prompt: chewScene('with {dog} lying on a living room rug, holding one chew between its front paws and gnawing on one end. Its mouth and paws cover only that end, so the rest of the chew stays clearly visible. Any other chews from the photo rest on the rug in front of it. Soft window daylight, a sofa and a basket of dog toys softly out of focus. A real family home.')
  },
  {
    name: 'By the food bowl',
    description: 'Kitchen floor beside a steel dog bowl and a leash',
    prompt: chewScene('resting on a wooden kitchen floor beside a stainless steel dog bowl, with a leather leash coiled nearby. Plain daylight, the lower cabinets of an ordinary lived-in kitchen softly out of focus. Low camera angle, close to the floor.')
  },
  {
    name: 'Dog bed',
    description: 'On a plush dog bed, the dog asleep beside them',
    prompt: chewScene('resting on a soft, well-used plush dog bed, with {dog} asleep and curled up at the other end of the bed, a little out of focus. Warm afternoon light from a nearby window.')
  },
  {
    name: 'Backyard grass',
    description: 'On short grass, the dog waiting a few steps back',
    prompt: chewScene('resting on short green lawn grass on a sunny day, with {dog} sitting a few steps behind them, looking at the chews, softly out of focus. A wooden fence and garden in the far background.')
  },
  {
    name: 'Gift bag',
    description: 'Spilling from a kraft paper bag with twine and a collar',
    prompt: chewScene('spilling out of a small kraft paper gift bag tied with twine, on a rustic wood table, with a leather dog collar and a sprig of evergreen beside them. Understated holiday gift photo, warm light.')
  },
  {
    name: 'Cut ends close-up',
    description: 'Close shot on a dark board showing the sawn ends and marrow',
    prompt: chewScene('arranged on a dark wooden board and photographed up close from a low angle, so the flat saw-cut ends and the porous marrow inside are sharp and easy to see. Soft side light that brings out the texture. Shallow depth of field.')
  },
  {
    name: 'Chew studio',
    description: 'Seamless off-white backdrop, pieces spaced out, for listings',
    prompt: chewScene('on a seamless warm off-white studio backdrop, with a little space between the pieces, lit with large soft lights from above and the side, soft natural shadows under them. Simple, clean e-commerce product shot with nothing else in frame.')
  }
];

export async function listPresets() {
  // seeds any built-in that isn't stored yet, so scenes added later show up too
  const stored = await db.scenePreset.findMany({ where: { builtIn: true }, select: { name: true, kind: true } });
  const builtIns = [
    ...BUILT_IN.map((p) => ({ ...p, kind: 'antler' })),
    ...BUILT_IN_CHEWS.map((p) => ({ ...p, kind: 'chew' }))
  ];
  const missing = builtIns.filter((p) => !stored.some((s) => s.name === p.name && s.kind === p.kind));
  if (missing.length) await db.scenePreset.createMany({ data: missing.map((p) => ({ ...p, builtIn: true })) });

  return db.scenePreset.findMany({
    where: { archivedAt: null },
    orderBy: [{ builtIn: 'desc' }, { createdAt: 'asc' }],
    select: { id: true, name: true, description: true, prompt: true, kind: true, builtIn: true, createdAt: true }
  });
}

const COUNT_PHRASES: Record<AntlerCount, string> = {
  one: 'the single antler (exactly one antler, no more)',
  pair: 'both antlers of the matching pair (exactly two antlers, no more and no fewer)',
  set: 'every antler in the set (the same number of antlers as the photo, no more and no fewer)'
};

const CHEW_COUNT_PHRASES: Record<AntlerCount, string> = {
  one: 'the single chew (exactly one piece, no more)',
  pair: 'both chews (exactly two pieces, no more and no fewer)',
  set: 'every chew in the pack (the same number of pieces as the photo, no more and no fewer)'
};

export function guessCount(title: string): AntlerCount {
  if (/\b(\d+)[- ]?(pack|pc|pcs|pieces)\b|\bset of\b|\bbundle\b/i.test(title)) return 'set';
  if (/\bpair\b|\bmatching\b|\bset\b/i.test(title)) return 'pair';
  return 'one';
}

export function guessSubject(product: { title: string; productType: string; tags: string[] }): Subject {
  if (/dog chew/i.test(product.productType)) return 'chew';
  const text = `${product.title} ${product.tags.join(' ')}`;
  return /\b(dog|pet)\b.*\b(chews?|treats?)\b|\bchews?\b/i.test(text) ? 'chew' : 'antler';
}

// Size names straight from the listings: "4-Pack LG A+ Moose", "XXL Base (3Lbs-A/B)", "L - Flat (Grade C)"
type ChewSize = 'small' | 'medium' | 'large' | 'xl' | 'xxl';

function chewSize(text: string): ChewSize | null {
  // "Small - Large" in a title is the range the listing covers, not a size
  if (/\b(small|medium|large|S|M|L)\s*(-|–|to)\s*(medium|large|X*L)\b/i.test(text)) return null;
  if (/\bsuper chewer|\bpower chewer|\baggressive chewer/i.test(text)) return 'xl';
  if (/\bX{2,3}L\b|\bX{2,3}-?large\b/i.test(text)) return 'xxl';
  if (/\bXL\b|\bXLG\b|\bx-?large\b|\bextra large\b/i.test(text)) return 'xl';
  if (/\bL\b|\bLG\b|\blarge\b/i.test(text)) return 'large';
  if (/\bM\b|\bMD\b|\bmedium\b/i.test(text)) return 'medium';
  if (/\bS\b|\bSM\b|\bsmall\b/i.test(text)) return 'small';
  return null;
}

const DOGS: Record<ChewSize, string> = {
  small: 'a small dog such as a Jack Russell terrier or a dachshund',
  medium: 'a medium-sized dog such as a border collie or a spaniel',
  large: 'a large dog such as a Labrador or a golden retriever',
  xl: 'a big, strong dog such as a German shepherd or a husky',
  xxl: 'a very large, powerful dog such as a Bernese mountain dog or a Rottweiler'
};

const SIZE_LABELS: Record<ChewSize, string> = {
  small: 'small, for small dogs',
  medium: 'medium, for medium dogs',
  large: 'large, for large dogs',
  xl: 'extra large, for big, strong chewers',
  xxl: 'XXL, heavy pieces for the biggest, most powerful chewers'
};

function chewCuts(text: string) {
  const cuts: string[] = [];
  if (/\bsplit/i.test(text)) cuts.push('split lengthwise, so one flat face shows the porous honeycomb marrow');
  if (/\bflat\b|\bpaddle/i.test(text)) cuts.push('flat slabs cut from a moose antler paddle, with smooth outer faces and sawn edges');
  if (/\bfork/i.test(text)) cuts.push('Y-shaped forks cut where a tine branches off the beam, every end sawn flat');
  if (/\bbases?\b/i.test(text)) cuts.push('heavy base sections with the knobbly burr at one end and a flat saw cut at the other');
  if (/\b(whole|entire)\b/i.test(text)) cuts.push('whole antlers, not cut into pieces');
  if (/\btips?\b/i.test(text)) cuts.push('tine tips with one sawn end and one natural point');
  return cuts.length ? cuts.join('; ') : 'sections of antler with flat saw-cut ends that show the pale, porous marrow core';
}

function chewSpecies(text: string) {
  const found = ['moose', 'elk', 'deer'].filter((s) => new RegExp(`\\b${s}\\b`, 'i').test(text));
  return found.length ? found.join(' and ') : 'naturally shed';
}

// The variant says more than the title on mixed listings, so it wins when one is picked
export function chewDetails(title: string, variant?: string | null) {
  const text = variant?.trim() || title;
  const size = chewSize(text) ?? chewSize(title);
  const detail = `${chewSpecies(`${text} ${title}`)} antler dog chews${size ? `, ${SIZE_LABELS[size]}` : ''}: ${chewCuts(text)}.`;
  const dog = size ? DOGS[size] : 'a dog whose size suits the chews, such as a Labrador';
  return { detail, dog };
}

// Amend mode: change an existing listing photo instead of building a new scene around the antler
const EDIT_LEAD = 'Edit the first reference photo';

export function editPrompt(instruction: string) {
  return `${EDIT_LEAD}. Make this change and nothing else:\n${instruction.trim()}\n\nKeep everything the change doesn't mention as it is in the photo: the framing, the background, the lighting and every object in it.\n\nThe antler must stay exactly as photographed unless the change is about the antler itself. Reproduce {antlers} with the same silhouette, the same number, length and curvature of every tine, the same burr, and the same colour, texture, cracks, chips and staining. Do not add, remove, duplicate, mirror or reshape any antler or tine.\n\n${WEAR}\n\nPhotorealistic. No text, no logos, no watermarks.`;
}

export function buildPrompt(
  prompt: string,
  count: AntlerCount,
  extraReferences: number,
  chew?: { detail: string; dog: string }
) {
  let text = prompt.replaceAll('{antlers}', COUNT_PHRASES[count]).replaceAll('{chews}', CHEW_COUNT_PHRASES[count]);
  if (chew) text = text.replaceAll('{chew}', chew.detail).replaceAll('{dog}', chew.dog);
  if (extraReferences > 0) {
    const thing = chew ? 'chews' : 'antler';
    text += `\n\nThe first image is the main reference. The other ${extraReferences === 1 ? 'image shows' : `${extraReferences} images show`} the same ${thing} from other angles; use them only to get the shape and texture right.`;
  }
  return text;
}

export interface StudioMedia {
  id: string;
  alt: string | null;
  url: string;
  width: number;
  height: number;
}

export function toProductGid(id: string): string {
  return id.startsWith('gid://') ? id : `gid://shopify/Product/${id.replace(/\D/g, '')}`;
}

export async function loadProduct(productId: string) {
  const res = await appAdmin()(
    `query StudioProduct($id: ID!) {
      product(id: $id) {
        id
        title
        handle
        productType
        tags
        variants(first: 100) { nodes { title } }
        media(first: 50) {
          nodes {
            id
            alt
            mediaContentType
            ... on MediaImage { image { url width height } }
          }
        }
      }
    }`,
    { id: toProductGid(productId) }
  );
  if (res.errors?.length) throw new Error(res.errors[0].message);
  const product = res.data?.product;
  if (!product) return null;

  const media: StudioMedia[] = product.media.nodes
    .filter((m: any) => m.mediaContentType === 'IMAGE' && m.image)
    .map((m: any) => ({ id: m.id, alt: m.alt, url: m.image.url, width: m.image.width, height: m.image.height }));

  const variants: string[] = product.variants.nodes
    .map((v: { title: string }) => v.title)
    .filter((t: string) => t !== 'Default Title');

  return {
    id: product.id as string,
    title: product.title as string,
    handle: product.handle as string,
    productType: (product.productType ?? '') as string,
    tags: (product.tags ?? []) as string[],
    variants,
    media
  };
}

// Gemini only takes these shapes
const GEMINI_RATIOS = ['1:1', '2:3', '3:2', '3:4', '4:3', '4:5', '5:4', '9:16', '16:9'];

function closestRatio(width: number, height: number) {
  const diff = (r: string) => {
    const [w, h] = r.split(':').map(Number);
    return Math.abs(Math.log(w / h) - Math.log(width / height));
  };
  return GEMINI_RATIOS.reduce((best, r) => (diff(r) < diff(best) ? r : best));
}

async function fetchReference(url: string) {
  const sized = `${url}${url.includes('?') ? '&' : '?'}width=1536&format=pjpg`;
  const res = await fetch(sized, { headers: { Accept: 'image/jpeg' } });
  if (!res.ok) throw new Error(`couldn't load product photo (${res.status})`);
  return { bytes: Buffer.from(await res.arrayBuffer()), mimeType: 'image/jpeg' };
}

export async function generateScene(opts: {
  productId: string;
  sourceMediaIds: string[];
  presetName: string;
  prompt: string;
  count: AntlerCount;
  subject: Subject;
  variant?: string | null;
  model: ImageModel;
  imageSize: ImageSize;
  aspectRatio: string;
}) {
  if (!env.GEMINI_API_KEY) throw new Error('GEMINI_API_KEY is not set');

  const product = await loadProduct(opts.productId);
  if (!product) throw new Error('Product not found');
  const chew = opts.subject === 'chew' ? chewDetails(product.title, opts.variant) : undefined;

  // Main photo first, then up to five other angles as extra references
  const sources = opts.sourceMediaIds
    .map((id) => product.media.find((m) => m.id === id))
    .filter((m) => m !== undefined)
    .slice(0, 6);
  if (sources.length === 0) throw new Error('Pick a photo to generate from');

  const prompt = buildPrompt(opts.prompt, opts.count, sources.length - 1, chew);
  // A retouch in a different shape than the original gets reframed, so it keeps the photo's ratio
  const retouch = opts.prompt.startsWith(RETOUCH_LEAD) || opts.prompt.startsWith(EDIT_LEAD);
  const aspectRatio = retouch ? closestRatio(sources[0].width, sources[0].height) : opts.aspectRatio;
  const images = await Promise.all(sources.map((m) => fetchReference(m.url)));
  const out = await generateImage({
    apiKey: env.GEMINI_API_KEY,
    model: opts.model,
    prompt,
    images,
    aspectRatio,
    imageSize: opts.imageSize
  });

  return db.generatedImage.create({
    data: {
      productGid: product.id,
      sourceMediaIds: sources.map((m) => m.id),
      presetName: opts.presetName,
      prompt,
      model: opts.model,
      imageSize: opts.imageSize,
      aspectRatio,
      bytes: out.bytes,
      mimeType: out.mimeType
    },
    select: GENERATED_SELECT
  });
}

// Every amendment made on the way to this image, oldest first
async function changesSoFar(image: { instruction: string | null; parentId: string | null }) {
  const changes: string[] = [];
  let cursor = image;
  while (cursor.instruction) {
    changes.unshift(cursor.instruction);
    if (!cursor.parentId) break;
    const prev = await db.generatedImage.findUnique({ where: { id: cursor.parentId }, select: { instruction: true, parentId: true } });
    if (!prev) break;
    cursor = prev;
  }
  return changes;
}

// What "start fresh" builds its prompt from: the scene prompt this image came from and the corrections since
export async function chainSummary(imageId: string) {
  const image = await db.generatedImage.findUniqueOrThrow({
    where: { id: imageId },
    select: { prompt: true, instruction: true, parentId: true }
  });
  return { basePrompt: image.prompt, changes: await changesSoFar(image) };
}

// Edits an earlier generated image. The model gets that image, the original reference photos,
// the original scene prompt and every change asked for so far, so nothing drifts from the real antler.
export async function amendScene(opts: { imageId: string; instruction: string; model: ImageModel; imageSize: ImageSize }) {
  if (!env.GEMINI_API_KEY) throw new Error('GEMINI_API_KEY is not set');

  const parent = await db.generatedImage.findUniqueOrThrow({ where: { id: opts.imageId } });
  const history = await changesSoFar(parent);

  const product = await loadProduct(parent.productGid);
  if (!product) throw new Error('Product not found');
  const references = parent.sourceMediaIds
    .map((id) => product.media.find((m) => m.id === id))
    .filter((m) => m !== undefined);

  const earlier = history.length
    ? `\n\nChanges already made to it, in order:\n${history.map((h, i) => `${i + 1}. ${h}`).join('\n')}`
    : '';

  const prompt = `The first image is a photo you created from the original instructions below.${earlier}

Now edit that photo with this change: ${opts.instruction.trim()}

Keep everything else about the photo the same: composition, framing, lighting and props, unless the change says otherwise.

${references.length ? `The ${references.length === 1 ? 'next image is the original reference photo' : `next ${references.length} images are the original reference photos`} of the real antler. The antler in the edited photo must still match ${references.length === 1 ? 'it' : 'them'} exactly; the change must never alter the antler's shape, tines, colour or markings unless it explicitly asks to.\n\n` : ''}Original instructions (still apply unless the change says otherwise):
${parent.prompt}`;

  const images = [
    { bytes: Buffer.from(parent.bytes), mimeType: parent.mimeType },
    ...(await Promise.all(references.map((m) => fetchReference(m.url))))
  ];
  const out = await generateImage({
    apiKey: env.GEMINI_API_KEY,
    model: opts.model,
    prompt,
    images,
    aspectRatio: parent.aspectRatio,
    imageSize: opts.imageSize
  });

  return db.generatedImage.create({
    data: {
      productGid: parent.productGid,
      sourceMediaIds: parent.sourceMediaIds,
      presetName: parent.presetName,
      prompt: parent.prompt,
      model: opts.model,
      imageSize: opts.imageSize,
      aspectRatio: parent.aspectRatio,
      bytes: out.bytes,
      mimeType: out.mimeType,
      parentId: parent.id,
      instruction: opts.instruction.trim()
    },
    select: GENERATED_SELECT
  });
}

// When amending has gone as far as it can, start over from the real photos with everything learned
// built into the prompt. The last attempt can ride along as a loose reference, but it's never edited.
export async function startFresh(opts: {
  imageId: string;
  prompt: string;
  includeLatest: boolean;
  model: ImageModel;
  imageSize: ImageSize;
}) {
  if (!env.GEMINI_API_KEY) throw new Error('GEMINI_API_KEY is not set');

  const latest = await db.generatedImage.findUniqueOrThrow({ where: { id: opts.imageId } });
  const product = await loadProduct(latest.productGid);
  if (!product) throw new Error('Product not found');

  const references = latest.sourceMediaIds
    .map((id) => product.media.find((m) => m.id === id))
    .filter((m) => m !== undefined);
  if (references.length === 0) throw new Error('The original reference photos are no longer on the product');

  const images = await Promise.all(references.map((m) => fetchReference(m.url)));
  if (opts.includeLatest) images.push({ bytes: Buffer.from(latest.bytes), mimeType: latest.mimeType });

  const out = await generateImage({
    apiKey: env.GEMINI_API_KEY,
    model: opts.model,
    prompt: opts.prompt,
    images,
    aspectRatio: latest.aspectRatio,
    imageSize: opts.imageSize
  });

  // A new chain: this prompt becomes the base that later amendments build on
  return db.generatedImage.create({
    data: {
      productGid: latest.productGid,
      sourceMediaIds: latest.sourceMediaIds,
      presetName: `${latest.presetName.replace(/ \(fresh\)$/, '')} (fresh)`,
      prompt: opts.prompt,
      model: opts.model,
      imageSize: opts.imageSize,
      aspectRatio: latest.aspectRatio,
      bytes: out.bytes,
      mimeType: out.mimeType
    },
    select: GENERATED_SELECT
  });
}

function fileName(image: { id: string; presetName: string; mimeType: string }) {
  const slug = image.presetName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  return `${slug}-${image.id.slice(-6)}.${image.mimeType.includes('png') ? 'png' : 'jpg'}`;
}

async function stage(image: { id: string; presetName: string; mimeType: string; bytes: Uint8Array }) {
  const admin = appAdmin();
  const name = fileName(image);
  const bytes = new Uint8Array(image.bytes);
  const target = await createStagedUpload(admin, { filename: name, mimeType: image.mimeType, sizeBytes: bytes.length, kind: 'IMAGE' });
  await uploadToStagedTarget(target, bytes, image.mimeType, name);
  return target.resourceUrl;
}

export async function addToProduct(imageId: string, alt: string) {
  const image = await db.generatedImage.findUniqueOrThrow({ where: { id: imageId } });
  const resourceUrl = await stage(image);

  const res = await appAdmin()(
    `mutation AddProductImage($product: ProductUpdateInput!, $media: [CreateMediaInput!]) {
      productUpdate(product: $product, media: $media) {
        product { id media(first: 1, reverse: true) { nodes { id status } } }
        userErrors { field message }
      }
    }`,
    { product: { id: image.productGid }, media: [{ originalSource: resourceUrl, mediaContentType: 'IMAGE', alt }] }
  );
  const err = res.errors?.[0]?.message ?? res.data?.productUpdate?.userErrors?.[0]?.message;
  if (err) throw new Error(err);

  const mediaId = res.data.productUpdate.product.media.nodes[0]?.id ?? null;
  await db.generatedImage.update({ where: { id: imageId }, data: { status: 'ADDED', shopifyMediaId: mediaId } });
}

// Takes a photo off the listing. The file itself stays in Shopify's Files, so it can be put back.
export async function removeFromProduct(productId: string, mediaId: string) {
  const res = await appAdmin()(
    `mutation RemoveProductImage($files: [FileUpdateInput!]!) {
      fileUpdate(files: $files) {
        files { id }
        userErrors { field message }
      }
    }`,
    { files: [{ id: mediaId, referencesToRemove: [toProductGid(productId)] }] }
  );
  const err = res.errors?.[0]?.message ?? res.data?.fileUpdate?.userErrors?.[0]?.message;
  if (err) throw new Error(err);

  // a generated image that was on the listing can be added again
  await db.generatedImage.updateMany({ where: { shopifyMediaId: mediaId }, data: { status: 'NEW', shopifyMediaId: null } });
}

// imageIds is every listing photo in its new order. Videos and 3D models keep their slots.
export async function reorderProductMedia(productId: string, imageIds: string[]) {
  const admin = appAdmin();
  const id = toProductGid(productId);

  const current = await admin(
    `query ProductMediaOrder($id: ID!) {
      product(id: $id) { media(first: 250) { nodes { id mediaContentType } } }
    }`,
    { id }
  );
  if (current.errors?.length) throw new Error(current.errors[0].message);
  const nodes: { id: string; mediaContentType: string }[] = current.data?.product?.media.nodes ?? [];

  const images = nodes.filter((n) => n.mediaContentType === 'IMAGE').map((n) => n.id);
  if (images.length !== imageIds.length || images.some((i) => !imageIds.includes(i))) {
    throw new Error('The photos on this listing changed, reload and try again');
  }

  const queue = [...imageIds];
  const wanted = nodes.map((n) => (n.mediaContentType === 'IMAGE' ? queue.shift()! : n.id));
  const moves = wanted
    .map((mediaId, position) => ({ id: mediaId, newPosition: String(position) }))
    .filter((move, position) => nodes[position].id !== move.id);
  if (moves.length === 0) return;

  const res = await admin(
    `mutation ReorderProductMedia($id: ID!, $moves: [MoveInput!]!) {
      productReorderMedia(id: $id, moves: $moves) {
        job { id }
        mediaUserErrors { field message }
      }
    }`,
    { id, moves }
  );
  const err = res.errors?.[0]?.message ?? res.data?.productReorderMedia?.mediaUserErrors?.[0]?.message;
  if (err) throw new Error(err);
}

export async function saveToLibrary(imageId: string) {
  const image = await db.generatedImage.findUniqueOrThrow({ where: { id: imageId } });
  if (image.creativeId) return;

  const resourceUrl = await stage(image);
  const uploaded = await createFileAndWait(appAdmin(), resourceUrl, 'IMAGE', `AI scene: ${image.presetName}`);
  const creative = await db.creative.create({
    data: {
      kind: 'IMAGE',
      url: uploaded.url,
      shopifyFileId: uploaded.fileId,
      filename: fileName(image),
      width: uploaded.width,
      height: uploaded.height,
      tags: ['ai-scene', image.presetName.toLowerCase()],
      notes: 'Generated in the image studio'
    }
  });
  await db.generatedImage.update({ where: { id: imageId }, data: { creativeId: creative.id } });
}
