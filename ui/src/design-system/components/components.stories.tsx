import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState } from "react";
import cell from "../../fixtures/cell.png";
import {
  Button,
  Checkbox,
  Choice,
  Dialog,
  InkChoice,
  Matter,
  Menu,
  Occlusion,
  Print,
  Progress,
  TextArea,
  TextField,
  TopicItem,
  Trace,
} from ".";
import { INKS, type Ink } from "../ink";

const meta: Meta = {
  title: "Дизайн-система/Компоненты",
  decorators: [
    (Story) => (
      <div style={{ padding: 48, display: "grid", gap: 40, maxWidth: 720 }}>
        <Story />
      </div>
    ),
  ],
};
export default meta;

type Story = StoryObj;

export const Buttons: Story = {
  render: () => (
    <div style={{ display: "flex", gap: 12, alignItems: "center" }}>
      <Button shortcut="Enter">Начать повторение</Button>
      <Button variant="graphite">Дальше</Button>
      <Button variant="quiet">Завершить</Button>
      <Button variant="danger">Удалить тему</Button>
      <Button disabled>Недоступно</Button>
    </div>
  ),
};

export const ConfidenceChoice: Story = {
  render: function Render() {
    const [value, setValue] = useState<string | null>("likely");
    return (
      <Choice
        label="Насколько уверены?"
        value={value}
        onChange={setValue}
        options={[
          { value: "guess", label: "Угадываю" },
          { value: "likely", label: "Скорее знаю" },
          { value: "sure", label: "Точно знаю" },
        ]}
      />
    );
  },
};

export const Fields: Story = {
  render: () => (
    <>
      <TextField
        label="Ваш ответ"
        hint="Enter — проверить"
        defaultValue="альфа-кетоглутарата"
        matter
      />
      <TextField label="Название темы" error="Введите название темы" />
    </>
  ),
};

export const ProgressBar: Story = {
  render: () => <Progress label="Сессия" value={16} max={42} />,
};

export const TracesByRetention: Story = {
  name: "Следы памяти",
  render: () => (
    <div style={{ display: "grid", gap: 16, width: 240 }}>
      {[1, 0.75, 0.5, 0.25, 0.05].map((r) => (
        <Trace key={r} retention={r} />
      ))}
    </div>
  ),
};

export const TopicFade: Story = {
  name: "Темы в боковой панели",
  render: () => (
    <ul style={{ width: 240, padding: 0, margin: 0, display: "grid", gap: 2 }}>
      {[
        ["Держится крепко", 0.95],
        ["Начинает забываться", 0.7],
        ["Забывается", 0.45],
        ["Почти забыто", 0.1],
      ].map(([name, r]) => (
        <TopicItem key={name} name={name as string} due={3} retention={r as number} ink="green" />
      ))}
    </ul>
  ),
};

export const MemoryPrint: Story = {
  name: "Отпечаток памяти",
  render: () => (
    <Print
      label="Отпечаток памяти"
      strokes={Array.from({ length: 60 }, (_, i) => ({
        ink: INKS[Math.floor(i / 12)] as Ink,
        retention: i % 7 === 0 ? null : i % 5 === 0 ? 0.4 : 1,
      }))}
    />
  ),
};

export const TopicColour: Story = {
  name: "Цвет темы",
  render: function Render() {
    const [ink, setInk] = useState<Ink>("green");
    return <InkChoice label="Цвет темы" value={ink} onChange={setInk} />;
  },
};

export const Material: Story = {
  name: "Материал: Markdown и формулы",
  render: () => (
    <Matter
      text={
        "**Теорема Пифагора**: в прямоугольном треугольнике $a^2 + b^2 = c^2$.\n\n$$\\int_0^1 x^2\\,dx = \\frac{1}{3}$$\n\n- катеты $a$, $b$\n- гипотенуза $c$"
      }
    />
  ),
};

export const EditorFields: Story = {
  name: "Поля редактора",
  render: function Render() {
    const [text, setText] = useState("Митохондрии синтезируют {{c1::АТФ}}");
    const [checked, setChecked] = useState(true);
    return (
      <div style={{ display: "grid", gap: 24 }}>
        <TextArea
          label="Текст с пропусками"
          matter
          value={text}
          onChange={(e) => setText(e.target.value)}
          hint="Растёт вместе с текстом"
        />
        <TextArea label="Вопрос" value="" error="не должно быть пустым" onChange={() => {}} />
        <Checkbox checked={checked} onChange={(e) => setChecked(e.target.checked)}>
          Спрашивать и наоборот
        </Checkbox>
      </div>
    );
  },
};

export const ActionMenu: Story = {
  name: "Меню действий",
  render: () => (
    <div style={{ display: "flex", justifyContent: "flex-end", width: 240 }}>
      <Menu
        label="Действия с темой «Анатомия»"
        items={[
          { label: "Добавить подтему", onSelect: () => {} },
          { label: "Переименовать", onSelect: () => {} },
          { label: "Удалить…", danger: true, onSelect: () => {} },
        ]}
      />
    </div>
  ),
};

export const ConfirmDialog: Story = {
  name: "Подтверждение",
  render: function Render() {
    const [open, setOpen] = useState(true);
    return (
      <>
        <Button onClick={() => setOpen(true)}>Открыть</Button>
        <Dialog
          open={open}
          title="Удалить тему «Биохимия»?"
          onClose={() => setOpen(false)}
          actions={
            <>
              <Button variant="quiet" onClick={() => setOpen(false)}>
                Отмена
              </Button>
              <Button variant="danger" onClick={() => setOpen(false)}>
                Удалить тему
              </Button>
            </>
          }
        >
          <p>
            Вместе с ней удалятся 1 подтема и 4 упражнения с историей повторений. Это нельзя
            отменить.
          </p>
        </Dialog>
      </>
    );
  },
};

const cellRegions = [
  { x: 0.344, y: 0.39, width: 0.077, height: 0.113, label: "ядрышко" },
  { x: 0.675, y: 0.298, width: 0.15, height: 0.077, label: "митохондрия" },
  { x: 0.178, y: 0.658, width: 0.082, height: 0.127, label: "лизосома" },
];

export const Diagram: Story = {
  name: "Схема: вопрос и ответ",
  render: () => (
    <div style={{ display: "grid", gap: 24 }}>
      <Occlusion src={cell} alt="Клетка" regions={cellRegions} />
      <Occlusion src={cell} alt="Клетка" regions={cellRegions} reveal />
    </div>
  ),
};
