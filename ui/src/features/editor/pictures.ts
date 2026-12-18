import type { ClipboardEvent, DragEvent } from "react";
import { ApiError } from "../../lib/api";
import { useBackend } from "../../lib/backend";
import type { MediaInfo } from "../../lib/bindings";
import { insertAtCaret, pictureFiles, pictureMarkdown } from "../../lib/media";

type Field = HTMLTextAreaElement | HTMLInputElement;

/** A text field that takes Markdown, so a picture can go into it. */
function matterField(target: EventTarget | null): Field | null {
  return (target instanceof HTMLTextAreaElement || target instanceof HTMLInputElement) &&
    target.dataset.matter !== undefined
    ? target
    : null;
}

/** Caption from a file name; clipboard pictures are all called "image". */
function caption(file: File): string {
  const base = file.name.replace(/\.[^.]+$/, "").trim();
  return /^(image|изображение|screenshot.*|снимок.*)$/i.test(base) ? "" : base;
}

export function pictureProblem(error: unknown): string {
  return error instanceof ApiError && error.kind === "invalid"
    ? "Эту картинку не добавить: подойдут PNG, JPEG, WebP или GIF до 10 МБ."
    : "Не удалось добавить картинку. Попробуйте ещё раз.";
}

/**
 * Store picture files, and put pasted or dropped pictures into the Markdown
 * field they landed on. Problems go to `onProblem`.
 */
export function usePictures(onProblem: (message: string | null) => void) {
  const backend = useBackend();

  const upload = async (file: File): Promise<MediaInfo | null> => {
    try {
      const info = await backend.addMedia(new Uint8Array(await file.arrayBuffer()));
      onProblem(null);
      return info;
    } catch (error) {
      onProblem(pictureProblem(error));
      return null;
    }
  };

  const insert = async (field: Field, files: File[]) => {
    for (const file of files) {
      const info = await upload(file);
      if (info) insertAtCaret(field, pictureMarkdown(info.name, caption(file)));
    }
  };

  const take = (target: EventTarget | null, data: DataTransfer | null, prevent: () => void) => {
    const field = matterField(target);
    const files = pictureFiles(data);
    if (!field || !files.length) return;
    prevent();
    void insert(field, files);
  };

  return {
    upload,
    handlers: {
      onPaste: (e: ClipboardEvent) => take(e.target, e.clipboardData, () => e.preventDefault()),
      onDrop: (e: DragEvent) => take(e.target, e.dataTransfer, () => e.preventDefault()),
      onDragOver: (e: DragEvent) => {
        if (matterField(e.target) && e.dataTransfer.types.includes("Files")) e.preventDefault();
      },
    },
  };
}
