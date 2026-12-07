import {
  combineDateTimeToIso,
  formatTaskLine,
  injectObsidianBacklink,
  parseTaskLine,
  splitIsoDueDate,
} from "../parser";

describe("parser", () => {
  test("parses Russian task line with priority, due date, time, tag and id", () => {
    const line =
      "  - [ ] Купить молоко ⏫ 📅 2026-12-08 ⏰ 19:30 #vikunja [🔗](https://vikunja.example.com/tasks/42) %%[vikunja_id:: 42]%%";
    const parsed = parseTaskLine(line, 3, "#vikunja");
    expect(parsed).not.toBeNull();
    expect(parsed!.indent).toBe("  ");
    expect(parsed!.bullet).toBe("-");
    expect(parsed!.done).toBe(false);
    expect(parsed!.title).toBe("Купить молоко");
    expect(parsed!.priority).toBe(4);
    expect(parsed!.dueDate).toBe("2026-12-08");
    expect(parsed!.dueTime).toBe("19:30");
    expect(parsed!.vikunjaId).toBe(42);
    expect(parsed!.hasSyncTag).toBe(true);
  });

  test("parses completed line and preserves project hint", () => {
    const line = "* [x] Подготовить отчёт 🔺 📅 2026-12-07 ✅ 2026-12-07 #project/Работа #vikunja";
    const parsed = parseTaskLine(line, 0, "#vikunja");
    expect(parsed).not.toBeNull();
    expect(parsed!.done).toBe(true);
    expect(parsed!.bullet).toBe("*");
    expect(parsed!.priority).toBe(5);
    expect(parsed!.doneDate).toBe("2026-12-07");
    expect(parsed!.projectHint).toBe("Работа");
    expect(parsed!.hasSyncTag).toBe(true);
  });

  test("formats and re-parses round-trip cleanly", () => {
    const line = formatTaskLine({
      done: false,
      title: "Позвонить клиенту",
      vikunjaId: 99,
      priority: 3,
      dueDate: "2026-12-10",
      dueTime: "14:00",
      syncTag: "#vikunja",
      showTaskLink: true,
      serverUrl: "https://vikunja.example.com/",
    });

    expect(line).toContain("🔼");
    expect(line).toContain("📅 2026-12-10");
    expect(line).toContain("⏰ 14:00");
    expect(line).toContain("https://vikunja.example.com/tasks/99");
    expect(line).toContain("%%[vikunja_id:: 99]%%");

    const reparsed = parseTaskLine(line, 0, "#vikunja");
    expect(reparsed?.title).toBe("Позвонить клиенту");
    expect(reparsed?.vikunjaId).toBe(99);
    expect(reparsed?.dueDate).toBe("2026-12-10");
    expect(reparsed?.dueTime).toBe("14:00");
    expect(reparsed?.priority).toBe(3);
  });

  test("handles zero dates and round-trips local date/time", () => {
    expect(splitIsoDueDate("0001-01-01T00:00:00Z")).toEqual({
      dueDate: null,
      dueTime: null,
    });
    const iso = combineDateTimeToIso("2026-12-09", "09:15");
    expect(iso).not.toBeNull();
    const back = splitIsoDueDate(iso);
    expect(back.dueDate).toBe("2026-12-09");
    expect(back.dueTime).toBe("09:15");
  });

  test("injects obsidian backlink once", () => {
    const first = injectObsidianBacklink("", "Personal", "Notes/Daily.md");
    expect(first).toContain("obsidian://open?vault=Personal&file=Notes%2FDaily.md");
    const second = injectObsidianBacklink(first, "Personal", "Notes/Daily.md");
    expect(second).toBe(first);
  });
});
