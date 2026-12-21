import type { Exercise, Ink, Rating } from "../lib/bindings";
import type { MemorySeed } from "../lib/memoryBackend";
import { sampleLibrary } from "./library";
import type { SeedWaiting } from "../lib/memoryMcp";
import { sampleLibraryEn } from "./library.en";

type Cards = Record<number, [front: string, back: string][]>;

const RU: Cards = {
  11: [
    ["Какая кость образует турецкое седло?", "Клиновидная"],
    ["Сколько костей в мозговом отделе черепа?", "Восемь"],
    ["Какая кость черепа подвижна?", "Нижняя челюсть"],
    ["Где находится большое затылочное отверстие?", "В затылочной кости"],
    ["Какой шов соединяет теменные кости?", "Сагиттальный"],
    ["Какой шов соединяет лобную и теменные кости?", "Венечный"],
    ["В какой кости лежит внутреннее ухо?", "В височной"],
    ["Какая кость образует верхнюю часть носовой перегородки?", "Решётчатая"],
    ["Самая маленькая кость лицевого черепа?", "Слёзная"],
  ],
  12: [
    ["Чем иннервируется трапециевидная мышца?", "Добавочным нервом, XI пара"],
    [
      "Что делает кивательная мышца при одностороннем сокращении?",
      "Наклоняет голову к себе и поворачивает лицо в другую сторону",
    ],
    ["Какая мышца шеи лежит прямо под кожей?", "Подкожная мышца шеи, platysma"],
    ["Между какими мышцами проходит плечевое сплетение?", "Между передней и средней лестничными"],
    ["Чем иннервируется platysma?", "Лицевым нервом, VII пара"],
    ["К чему крепятся передняя и средняя лестничные мышцы?", "К первому ребру"],
    ["Какая мышца опускает подъязычную кость?", "Грудино-подъязычная"],
  ],
  20: [
    ["Сколько АТФ чистыми даёт гликолиз?", "Две"],
    ["Где в клетке идёт гликолиз?", "В цитозоле"],
    ["Какой витамин входит в состав кофермента А?", "B₅, пантотеновая кислота"],
    ["Какая связь соединяет аминокислоты?", "Пептидная"],
    ["Какой фермент начинает переваривать крахмал во рту?", "Амилаза слюны"],
    ["Главный внутриклеточный катион?", "Калий"],
    ["Какой сахар входит в состав РНК?", "Рибоза"],
    ["Что запасает глюкозу в печени?", "Гликоген"],
  ],
  21: [
    ["С чем соединяется ацетил-КоА в начале цикла?", "С оксалоацетатом"],
    ["Сколько CO₂ выделяется за один оборот?", "Две молекулы"],
    ["Какой фермент цикла встроен во внутреннюю мембрану?", "Сукцинатдегидрогеназа"],
    ["На каком шаге образуется FADH₂?", "Сукцинат → фумарат"],
    ["Во что превращается фумарат?", "В малат"],
    ["Какой фермент образует цитрат?", "Цитратсинтаза"],
    ["Сколько GTP даёт один оборот?", "Одну"],
    ["Что получается из малата?", "Оксалоацетат"],
  ],
  40: [
    ["If I ___ you, I would call her.", "were"],
    ["If it rains, we ___ at home.", "will stay"],
    ["If she had studied, she ___ the exam.", "would have passed"],
    ["Unless you hurry, you ___ the train.", "will miss"],
    ["I wish I ___ more time now.", "had"],
    ["If you heat ice, it ___.", "melts"],
    ["Had I known, I ___ earlier.", "would have come"],
    ["Provided that he ___, we can start.", "agrees"],
    ["If only I ___ said that yesterday!", "hadn’t"],
  ],
};

const EN: Cards = {
  11: [
    ["Which bone forms the sella turcica?", "The sphenoid"],
    ["How many bones make up the neurocranium?", "Eight"],
    ["Which skull bone moves?", "The mandible"],
    ["Where is the foramen magnum?", "In the occipital bone"],
    ["Which suture joins the parietal bones?", "The sagittal suture"],
    ["Which suture joins the frontal and parietal bones?", "The coronal suture"],
    ["Which bone holds the inner ear?", "The temporal bone"],
    ["Which bone forms the upper nasal septum?", "The ethmoid"],
    ["The smallest bone of the face?", "The lacrimal bone"],
  ],
  12: [
    ["What innervates the trapezius?", "The accessory nerve, CN XI"],
    [
      "What does one sternocleidomastoid do on its own?",
      "Tilts the head to its side and turns the face away",
    ],
    ["Which neck muscle lies just under the skin?", "The platysma"],
    ["Between which muscles does the brachial plexus pass?", "The anterior and middle scalenes"],
    ["What innervates the platysma?", "The facial nerve, CN VII"],
    ["Where do the anterior and middle scalenes insert?", "On the first rib"],
    ["Which muscle lowers the hyoid bone?", "The sternohyoid"],
  ],
  20: [
    ["Net ATP from glycolysis?", "Two"],
    ["Where in the cell does glycolysis run?", "In the cytosol"],
    ["Which vitamin is part of coenzyme A?", "B₅, pantothenic acid"],
    ["Which bond joins amino acids?", "The peptide bond"],
    ["Which enzyme starts digesting starch in the mouth?", "Salivary amylase"],
    ["The main cation inside cells?", "Potassium"],
    ["Which sugar is in RNA?", "Ribose"],
    ["What stores glucose in the liver?", "Glycogen"],
  ],
  21: [
    ["What does acetyl-CoA join at the start of the cycle?", "Oxaloacetate"],
    ["How many CO₂ are released per turn?", "Two"],
    ["Which enzyme of the cycle sits in the inner membrane?", "Succinate dehydrogenase"],
    ["Which step makes FADH₂?", "Succinate → fumarate"],
    ["What does fumarate turn into?", "Malate"],
    ["Which enzyme makes citrate?", "Citrate synthase"],
    ["How many GTP per turn?", "One"],
    ["What is made from malate?", "Oxaloacetate"],
  ],
  40: [
    ["yesterday I spoke (hablar)", "hablé"],
    ["we used to live (vivir)", "vivíamos"],
    ["they had (tener), once", "tuvieron"],
    ["it was three o’clock", "eran las tres"],
    ["I did (hacer)", "hice"],
    ["she used to be (ser)", "era"],
    ["you said (decir), tú", "dijiste"],
    ["I have written (escribir)", "he escrito"],
    ["they went (ir)", "fueron"],
  ],
};

/** What an AI program suggested, for the browser demo. */
const SUGGESTED: Record<"ru" | "en", { path: string[]; exercises: Exercise[] }> = {
  ru: {
    path: ["Биохимия", "Гормоны"],
    exercises: [
      {
        kind: "type_in",
        prompt: "Какой гормон снижает уровень глюкозы в крови?",
        answers: ["инсулин"],
        explanation: "Инсулин выделяют **β-клетки** поджелудочной железы.",
      },
      {
        kind: "multiple_choice",
        prompt: "Где вырабатывается адреналин?",
        options: [
          { text: "В мозговом слое надпочечников", correct: true },
          { text: "В корковом слое надпочечников", correct: false },
          { text: "В щитовидной железе", correct: false },
        ],
      },
      {
        kind: "matching",
        prompt: "Соедините железу и гормон",
        pairs: [
          { left: "Щитовидная", right: "тироксин" },
          { left: "Поджелудочная", right: "глюкагон" },
          { left: "Гипофиз", right: "гормон роста" },
        ],
      },
    ],
  },
  en: {
    path: ["Biochemistry", "Hormones"],
    exercises: [
      {
        kind: "type_in",
        prompt: "Which hormone lowers blood glucose?",
        answers: ["insulin"],
        explanation: "Insulin is released by the **β-cells** of the pancreas.",
      },
      {
        kind: "multiple_choice",
        prompt: "Where is adrenaline made?",
        options: [
          { text: "In the adrenal medulla", correct: true },
          { text: "In the adrenal cortex", correct: false },
          { text: "In the thyroid", correct: false },
        ],
      },
      {
        kind: "matching",
        prompt: "Match the gland and the hormone",
        pairs: [
          { left: "Thyroid", right: "thyroxine" },
          { left: "Pancreas", right: "glucagon" },
          { left: "Pituitary", right: "growth hormone" },
        ],
      },
    ],
  },
};

/** The topic one addition of the demo went to, and its exercises: two answered, the rest new. */
const ADDED = { batch: 900, deck: 21 };

const DAY = 86_400_000;

/**
 * The library of the browser demo: the sample exercises, still new, and two
 * months of study behind them. Most of it is remembered, some is slipping.
 */
export function demoLibrary(locale: "ru" | "en", now = new Date()): MemorySeed {
  const base = locale === "en" ? sampleLibraryEn : sampleLibrary;
  const exercises: NonNullable<MemorySeed["exercises"]> = [];
  const log: { exerciseId: number; at: string; rating: Rating; durationMs: number }[] = [];
  const at = (days: number) => new Date(now.getTime() - days * DAY).toISOString();
  let n = 0;
  for (const [deckId, cards] of Object.entries(locale === "en" ? EN : RU)) {
    for (const [front, back] of cards) {
      const id = 200 + n;
      // Spread evenly but not in a pattern the eye can follow.
      const mix = (n * 37) % 41;
      const age = 6 + ((n * 53) % 88);
      const last = Math.min(age, 1 + (mix % 6));
      const slipping = n % 7 === 3;
      exercises.push({
        id,
        deckId: Number(deckId),
        exercise: { kind: "flashcard", front, back, reversible: false } satisfies Exercise,
        tags: [],
        createdAt: at(age),
        stability: slipping ? last / (3 + (mix % 5) * 6) : last * 2 + 6 + mix,
      });
      for (let day = age; day > last; day = Math.floor(day * 0.6))
        log.push({ exerciseId: id, at: at(day), rating: "good", durationMs: 14_000 });
      log.push({ exerciseId: id, at: at(last), rating: "good", durationMs: 11_000 });
      n++;
    }
  }
  log.sort((a, b) => a.at.localeCompare(b.at));
  const inks: Record<number, Ink> = {
    10: "blue",
    11: "red",
    12: "violet",
    20: "amber",
    21: "green",
    40: "blue",
  };
  const added = exercises.filter((e) => e.deckId === ADDED.deck).slice(0, 2);
  added.forEach((e) => (e.batch = ADDED.batch));
  const waiting: SeedWaiting = {
    id: ADDED.batch + 1,
    client: "Claude",
    createdAt: at(0),
    spaceId: 1,
    ...SUGGESTED[locale],
  };
  return {
    ...base,
    batches: [{ id: ADDED.batch, client: "Claude", createdAt: at(1) }],
    waiting: [waiting],
    decks: (base.decks ?? []).map((d) => ({ ...d, ...(inks[d.id] && { ink: inks[d.id] }) })),
    exercises: [
      ...exercises,
      ...(base.exercises ?? []).map((e) => ({
        ...e,
        createdAt: at(0),
        ...(e.deckId === ADDED.deck && { batch: ADDED.batch }),
      })),
    ],
    log,
  };
}
