// Fictional practice pages for the Judge Demo. The same data draws the sample
// photos (scripts/make-samples.ts) and provides the recorded reading used when
// no live model call is possible, so boxes always match the image.
import type { Reading } from './diagnose';
import hashes from './sampleHashes.json';

export const PAGE = { width: 1200, height: 1500 };
const LINE_X = 150;
const FIRST_LINE_Y = 640;
const LINE_GAP = 118;
const INK_SIZE = 64;

type SampleSource = {
  id: string;
  title: string;
  blurb: string;
  question: string[];
  working: string[];
  reading: Omit<Reading, 'question' | 'lines' | 'uncertain'>;
};

const sources: SampleSource[] = [
  {
    id: 'stars',
    title: 'Mei’s star stickers',
    blurb: 'Fraction of a remainder',
    question: [
      'Mei has 60 star stickers. She gives 1/5 of them to Ali.',
      'Then she gives 1/3 of the remaining stickers to Ben.',
      'How many stickers does Mei have left?',
    ],
    working: [
      '60 ÷ 5 = 12',
      '60 − 12 = 48',
      '60 ÷ 3 = 20',
      '48 − 20 = 28',
      'Ans: 28 stickers',
    ],
    reading: {
      firstWrongLine: 2,
      misconception: 'fraction_of_remainder_vs_whole',
      concept: 'fraction_of_remainder',
      numbers: [60, 1, 5, 1, 3],
      expression: null,
      pupilAnswer: '28',
      pointingQuestion:
        'In this line, which stickers are you sharing with Ben: all 60, or the ones left after Ali?',
      observation: 'The second share is taken from the starting amount.',
    },
  },
  {
    id: 'ribbon',
    title: 'Jun’s ribbon',
    blurb: 'Same idea, new story',
    question: [
      'Jun had 120 cm of ribbon. He used 1/4 of it for a card.',
      'He used 2/5 of the remaining ribbon for a gift.',
      'How much ribbon was left?',
    ],
    working: [
      '120 ÷ 4 = 30',
      '120 − 30 = 90',
      '2/5 of 120 = 48',
      '90 − 48 = 42',
      'Ans: 42 cm',
    ],
    reading: {
      firstWrongLine: 2,
      misconception: 'fraction_of_remainder_vs_whole',
      concept: 'fraction_of_remainder',
      numbers: [120, 1, 4, 2, 5],
      expression: null,
      pupilAnswer: '42',
      pointingQuestion:
        'Read the question again: the gift uses a fraction of which length of ribbon?',
      observation: 'The second fraction is taken from the full ribbon.',
    },
  },
  {
    id: 'farm',
    title: 'Goats and hens',
    blurb: 'Two clues to satisfy',
    question: [
      'A farmer has 9 goats and hens altogether.',
      'The animals have 26 legs in all.',
      'How many goats are there?',
    ],
    working: ['5 + 4 = 9', '5 goats, 4 hens', 'Ans: 5 goats'],
    reading: {
      firstWrongLine: 1,
      misconception: 'ignored_second_constraint',
      concept: 'two_kinds_total',
      numbers: [9, 26, 4, 2],
      expression: null,
      pupilAnswer: '5',
      pointingQuestion:
        'Your animals add up. Which other clue in the question could you test them against?',
      observation: 'The head count is checked; the legs are not.',
    },
  },
  {
    id: 'beads',
    title: 'Lina’s beads',
    blurb: 'Sound working',
    question: [
      'Lina has 72 beads. She uses 1/6 of them for a bracelet.',
      'She uses 1/4 of the remaining beads for a necklace.',
      'How many beads does Lina have left?',
    ],
    working: [
      '72 ÷ 6 = 12',
      '72 − 12 = 60',
      '60 ÷ 4 = 15',
      '60 − 15 = 45',
      'Ans: 45 beads',
    ],
    reading: {
      firstWrongLine: null,
      misconception: 'none',
      concept: 'fraction_of_remainder',
      numbers: [72, 1, 6, 1, 4],
      expression: null,
      pupilAnswer: '45',
      pointingQuestion:
        'Why did you subtract before taking the second fraction?',
      observation: 'Each step follows from the one before.',
    },
  },
];

export type Sample = SampleSource & {
  image: string;
  sha256: string | null;
  layout: { text: string; x: number; y: number; size: number }[];
  recorded: Reading;
};

export const samples: Sample[] = sources.map((source) => {
  const layout = source.working.map((text, i) => ({
    text,
    x: LINE_X + (i % 2) * 14,
    y: FIRST_LINE_Y + i * LINE_GAP,
    size: INK_SIZE,
  }));
  return {
    ...source,
    image: `/samples/${source.id}.jpg`,
    sha256: (hashes as Record<string, string>)[source.id] ?? null,
    layout,
    recorded: {
      ...source.reading,
      question: source.question.join(' '),
      uncertain: false,
      lines: layout.map((l) => {
        const width = l.text.length * l.size * 0.365 + 22;
        return {
          text: l.text,
          box: [
            (l.x - 12) / PAGE.width,
            (l.y - l.size * 0.82) / PAGE.height,
            width / PAGE.width,
            (l.size * 1.12) / PAGE.height,
          ].map((v) => Math.round(v * 1000) / 1000),
        };
      }),
    },
  };
});

export const sampleById = (id: string | undefined) =>
  samples.find((s) => s.id === id) ?? null;
