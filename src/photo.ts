// Shrinks a photo in the browser before upload. Re-encoding through a canvas
// also drops EXIF data such as location.
const MAX_SIDE = 1600;

export async function preparePhoto(file: File): Promise<Blob> {
  if (!file.type.startsWith('image/'))
    throw new Error('Please choose a photo of your working.');
  const bitmap = await createImageBitmap(file).catch(() => null);
  if (!bitmap) throw new Error('That photo could not be opened. Try another.');
  const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext('2d')!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  const blob = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob(resolve, 'image/jpeg', 0.85),
  );
  if (!blob) throw new Error('That photo could not be prepared. Try another.');
  return blob;
}

export function learnerKey(): string {
  const stored = localStorage.getItem('tutorpen.learner');
  if (stored && /^[a-f0-9-]{36}$/.test(stored)) return stored;
  const fresh = crypto.randomUUID();
  localStorage.setItem('tutorpen.learner', fresh);
  return fresh;
}
