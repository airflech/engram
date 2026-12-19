import type { MemorySeed } from "../lib/memoryBackend";
import { CELL, sampleLibrary } from "./library";

/** The demo library in English, for visitors whose interface is English. */
export const sampleLibraryEn: MemorySeed = {
  spaces: [
    { id: 1, name: "Medical school, year 2" },
    { id: 2, name: "Spanish A2" },
  ],
  decks: [
    { id: 10, spaceId: 1, parentId: null, name: "Anatomy", position: 0 },
    { id: 11, spaceId: 1, parentId: 10, name: "Skull bones", position: 0 },
    { id: 12, spaceId: 1, parentId: 10, name: "Neck muscles", position: 1 },
    { id: 20, spaceId: 1, parentId: null, name: "Biochemistry", position: 1 },
    { id: 21, spaceId: 1, parentId: 20, name: "Krebs cycle", position: 0 },
    { id: 40, spaceId: 2, parentId: null, name: "Past tenses", position: 0 },
  ],
  media: sampleLibrary.media ?? {},
  exercises: [
    {
      id: 130,
      deckId: 10,
      exercise: {
        kind: "image_occlusion",
        image: CELL,
        regions: [
          { x: 0.344, y: 0.39, width: 0.077, height: 0.113, label: "nucleolus" },
          { x: 0.375, y: 0.538, width: 0.125, height: 0.077, label: "nucleus" },
          { x: 0.675, y: 0.298, width: 0.15, height: 0.077, label: "mitochondrion" },
          { x: 0.178, y: 0.658, width: 0.082, height: 0.127, label: "lysosome" },
          { x: 0.025, y: 0.442, width: 0.088, height: 0.115, label: "cell membrane" },
        ],
        explanation: "Mitochondria make ATP; ribosomes are assembled in the nucleolus.",
      },
      tags: ["cytology"],
    },
    {
      id: 100,
      deckId: 21,
      exercise: {
        kind: "type_in",
        prompt: "Which enzyme turns isocitrate into α-ketoglutarate?",
        answers: ["isocitrate dehydrogenase"],
        explanation: "The reaction releases CO₂ and reduces NAD⁺.",
      },
      tags: ["exam", "enzymes"],
    },
    {
      id: 101,
      deckId: 21,
      exercise: {
        kind: "cloze",
        text: "The Krebs cycle runs in the {{c1::mitochondrial matrix}} and yields {{c2::3}} NADH per turn.",
      },
      tags: ["exam"],
    },
    {
      id: 102,
      deckId: 21,
      exercise: {
        kind: "ordering",
        prompt: "Put the cycle's metabolites in order",
        items: ["Citrate", "Isocitrate", "α-Ketoglutarate", "Succinyl-CoA"],
      },
      tags: [],
    },
    {
      id: 103,
      deckId: 21,
      exercise: {
        kind: "flashcard",
        front: "Net equation of acetyl-CoA oxidation",
        back: "$$\\text{Acetyl-CoA} + 3\\,NAD^+ + FAD + GDP + P_i \\to 2\\,CO_2 + 3\\,NADH + FADH_2 + GTP$$",
        reversible: false,
      },
      tags: ["formulas"],
    },
    {
      id: 110,
      deckId: 12,
      exercise: {
        kind: "multiple_choice",
        prompt: "Which muscles raise the hyoid bone?",
        options: [
          { text: "Digastric", correct: true },
          { text: "Stylohyoid", correct: true },
          { text: "Sternohyoid", correct: false },
        ],
      },
      tags: [],
    },
    {
      id: 120,
      deckId: 40,
      exercise: {
        kind: "cloze",
        text: "Ayer {{fui::ir}} al mercado y {{compré::comprar}} pan.",
      },
      tags: ["pretérito"],
    },
  ],
};
