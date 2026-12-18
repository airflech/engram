import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "./App";

const api = vi.hoisted(() => ({ getAppInfo: vi.fn() }));
vi.mock("./lib/api", () => api);

describe("App", () => {
  beforeEach(() => {
    api.getAppInfo.mockReset();
  });

  it("shows loading state first", () => {
    api.getAppInfo.mockImplementation(() => new Promise(() => {}));
    render(<App />);
    expect(screen.getByRole("status")).toHaveTextContent("Открываем базу");
  });

  it("shows versions reported by the core", async () => {
    api.getAppInfo.mockResolvedValue({ version: "0.1.0", schemaVersion: 1, spaces: 3 });
    render(<App />);
    expect(await screen.findByText(/Версия 0\.1\.0/)).toHaveTextContent("пространств: 3");
  });

  it("explains when running without the desktop core", async () => {
    api.getAppInfo.mockResolvedValue(null);
    render(<App />);
    expect(await screen.findByText(/ядро не подключено/)).toBeInTheDocument();
  });

  it("reports a database error", async () => {
    api.getAppInfo.mockImplementation(() => Promise.reject(new Error("disk full")));
    render(<App />);
    expect(await screen.findByRole("alert")).toHaveTextContent("disk full");
  });

  it("reports a non-Error rejection", async () => {
    api.getAppInfo.mockImplementation(() => Promise.reject("locked"));
    render(<App />);
    expect(await screen.findByRole("alert")).toHaveTextContent("locked");
  });
});
