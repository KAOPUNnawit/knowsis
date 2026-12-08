// The sample decks, built from scripts/samples by its build script; every statement on them is listed in scripts/samples/FACTS.md.
export const SAMPLES = [
  { id: 'cellular-respiration', label: 'Biology', file: 'cellular-respiration.pdf', title: 'Sample · Cellular respiration' },
  { id: 'cardiac-cycle', label: 'Medicine', file: 'cardiac-cycle.pdf', title: 'Sample · The cardiac cycle' },
  { id: 'laws-of-motion', label: 'Physics', file: 'laws-of-motion.pdf', title: 'Sample · Forces and the laws of motion' },
] as const;
export type Sample = (typeof SAMPLES)[number];

/** A sample's PDF, as the file a person would have picked. */
export async function loadSample(sample: Sample): Promise<File> {
  const response = await fetch(`${import.meta.env.BASE_URL}samples/${sample.file}`);
  if (!response.ok) throw new Error(`The ${sample.label} sample did not load (HTTP ${response.status}).`);
  return new File([await response.blob()], sample.file, { type: 'application/pdf' });
}
