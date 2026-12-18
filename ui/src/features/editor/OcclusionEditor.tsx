import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { Occlusion, regionStyle, TextField } from "../../design-system/components";
import type { Content, MediaInfo, Region } from "../../lib/bindings";
import { useMediaUrl } from "../../lib/mediaUrl";
import { pictureFiles } from "../../lib/media";
import { MIN, nudged, spanned } from "./regions";
import { Rows } from "./Rows";
import s from "./Editor.module.css";

type ImageOcclusion = Extract<Content, { kind: "image_occlusion" }>;

const ACCEPT = "image/png,image/jpeg,image/webp,image/gif";

export interface OcclusionEditorProps {
  content: ImageOcclusion;
  onChange: (content: Content) => void;
  errors: Record<string, string>;
  upload: (file: File) => Promise<MediaInfo | null>;
}

/** Pick a picture and mark the parts the learner has to name. */
export function OcclusionEditor({ content, onChange, errors, upload }: OcclusionEditorProps) {
  const mediaUrl = useMediaUrl();
  const stage = useRef<HTMLDivElement>(null);
  const [selected, setSelected] = useState<number | null>(null);
  const [draft, setDraft] = useState<{
    from: { x: number; y: number };
    to: { x: number; y: number };
  } | null>(null);
  const { regions } = content;
  const root = useRef<HTMLDivElement>(null);
  // A region just drawn: its label field takes the focus once rendered.
  const focusLabel = useRef<number | null>(null);
  useEffect(() => {
    if (focusLabel.current === null) return;
    root.current?.querySelector<HTMLInputElement>(`[data-region="${focusLabel.current}"]`)?.focus();
    focusLabel.current = null;
  }, [regions.length]);

  const setRegions = (next: Region[]) => onChange({ ...content, regions: next });
  const choose = async (file: File | undefined) => {
    if (!file) return;
    const info = await upload(file);
    if (info) onChange({ ...content, image: info.name });
  };

  const point = (e: PointerEvent) => {
    const box = stage.current?.getBoundingClientRect();
    if (!box?.width || !box.height) return { x: 0, y: 0 };
    return { x: (e.clientX - box.left) / box.width, y: (e.clientY - box.top) / box.height };
  };

  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 || e.target !== e.currentTarget) return;
    e.currentTarget.setPointerCapture?.(e.pointerId);
    const p = point(e);
    setDraft({ from: p, to: p });
  };
  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    if (draft) setDraft({ ...draft, to: point(e) });
  };
  const onPointerUp = (e: PointerEvent<HTMLDivElement>) => {
    if (!draft) return;
    const r = spanned(draft.from, point(e));
    setDraft(null);
    if (r.width < MIN || r.height < MIN) return;
    setRegions([...regions, r]);
    setSelected(regions.length);
    focusLabel.current = regions.length;
  };

  const onRegionKey = (i: number) => (e: KeyboardEvent<HTMLButtonElement>) => {
    const r = regions[i];
    if (!r) return;
    if (e.key === "Delete" || e.key === "Backspace") {
      e.preventDefault();
      setRegions(regions.filter((_, j) => j !== i));
      setSelected(null);
      return;
    }
    const next = nudged(r, e.key, e.shiftKey, e.altKey);
    if (!next) return;
    e.preventDefault();
    setRegions(regions.map((x, j) => (j === i ? next : x)));
  };

  const picker = (label: string) => (
    <label className={s.addRow}>
      {label}
      <input
        type="file"
        accept={ACCEPT}
        className={s.fileInput}
        onChange={(e) => {
          void choose(e.target.files?.[0]);
          e.target.value = "";
        }}
      />
    </label>
  );

  if (!content.image) {
    return (
      <div className={s.group}>
        <div
          className={s.dropZone}
          data-invalid={errors.image ? "" : undefined}
          onDragOver={(e) => {
            if (e.dataTransfer.types.includes("Files")) e.preventDefault();
          }}
          onDrop={(e) => {
            e.preventDefault();
            void choose(pictureFiles(e.dataTransfer)[0]);
          }}
        >
          <p className={s.dropTitle}>Перетащите сюда рисунок или схему</p>
          <p className={s.help}>
            PNG, JPEG, WebP или GIF до 10 МБ. Потом отметьте части, которые нужно назвать.
          </p>
          {picker("Выбрать картинку")}
        </div>
        {errors.image && <p className={s.error}>Выберите картинку</p>}
      </div>
    );
  }

  const shown = draft ? spanned(draft.from, draft.to) : null;
  return (
    <div ref={root} className={s.group}>
      <p className={s.help}>
        Обведите мышью часть, которую нужно назвать. Выбранную область двигают стрелки, Shift со
        стрелками меняет размер, Delete удаляет.
      </p>
      <Occlusion
        src={mediaUrl(content.image)}
        alt="Схема упражнения"
        regions={[]}
        className={s.stageFigure}
      >
        <div
          ref={stage}
          className={s.stage}
          data-stage=""
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={() => setDraft(null)}
        >
          {regions.map((r, i) => (
            <button
              key={i}
              type="button"
              className={s.region}
              style={regionStyle(r)}
              aria-label={`Область ${i + 1}${r.label ? `: ${r.label}` : ""}`}
              aria-pressed={selected === i}
              data-invalid={
                errors[`regions[${i}]`] || errors[`regions[${i}].label`] ? "" : undefined
              }
              onFocus={() => setSelected(i)}
              onKeyDown={onRegionKey(i)}
            >
              {i + 1}
            </button>
          ))}
          {shown && <span className={s.drawing} style={regionStyle(shown)} aria-hidden />}
        </div>
      </Occlusion>
      {picker("Заменить картинку")}

      <fieldset className={s.group}>
        <legend className={s.groupLabel}>Подписи</legend>
        <Rows
          items={regions}
          onChange={setRegions}
          blank={() => ({ x: 0.4, y: 0.45, width: 0.2, height: 0.1, label: "" })}
          addLabel="Добавить область"
          noun="область"
          error={errors.regions}
          render={(r, update, n) => (
            <TextField
              label={`Подпись ${n}`}
              matter
              data-region={n - 1}
              value={r.label}
              error={errors[`regions[${n - 1}].label`] ?? errors[`regions[${n - 1}]`]}
              onFocus={() => setSelected(n - 1)}
              onChange={(e) => update({ ...r, label: e.target.value })}
            />
          )}
        />
      </fieldset>
    </div>
  );
}
