import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "./App";
import { expectAccessible } from "./test/axe";

const api = vi.hoisted(() => ({ getAppInfo: vi.fn() }));
vi.mock("./lib/api", () => api);

const now = () => new Date(2026, 11, 18);

describe("App", () => {
  beforeEach(() => {
    api.getAppInfo.mockReset();
  });

  it("shows loading state first", () => {
    api.getAppInfo.mockImplementation(() => new Promise(() => {}));
    render(<App now={now} />);
    expect(screen.getByRole("status")).toHaveTextContent("Открываем базу");
  });

  it("invites to add material on first launch", async () => {
    api.getAppInfo.mockResolvedValue({ version: "0.1.0", schemaVersion: 1, spaces: 0 });
    const { container } = render(<App now={now} />);
    expect(
      await screen.findByRole("heading", { name: "Начните с материала, который нужно запомнить" }),
    ).toBeInTheDocument();
    expect(screen.getByText("Пятница, 18 декабря")).toBeInTheDocument();
    expect(screen.queryByText(/ядро не подключено/)).not.toBeInTheDocument();
    await expectAccessible(container);
  });

  it("shows nothing due once there are spaces", async () => {
    api.getAppInfo.mockResolvedValue({ version: "0.1.0", schemaVersion: 1, spaces: 2 });
    render(<App now={now} />);
    expect(
      await screen.findByRole("heading", { name: "На сегодня всё повторено" }),
    ).toBeInTheDocument();
  });

  it("explains when running without the desktop core", async () => {
    api.getAppInfo.mockResolvedValue(null);
    render(<App now={now} />);
    expect(await screen.findByText(/ядро не подключено/)).toBeInTheDocument();
  });

  it("reports a database error with what to do", async () => {
    api.getAppInfo.mockImplementation(() => Promise.reject(new Error("disk full")));
    render(<App now={now} />);
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "disk full. Перезапустите приложение.",
    );
  });

  it("reports a non-Error rejection", async () => {
    api.getAppInfo.mockImplementation(() => Promise.reject("locked"));
    render(<App now={now} />);
    expect(await screen.findByRole("alert")).toHaveTextContent("locked");
  });

  it("uses the real clock by default", async () => {
    api.getAppInfo.mockResolvedValue({ version: "0.1.0", schemaVersion: 1, spaces: 0 });
    render(<App />);
    expect(await screen.findByRole("heading", { level: 1 })).toBeInTheDocument();
  });
});
