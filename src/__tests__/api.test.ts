import { requestUrl } from "obsidian";
import { VikunjaApiClient } from "../api";

const mockRequestUrl = requestUrl as jest.Mock;

describe("VikunjaApiClient", () => {
  beforeEach(() => {
    mockRequestUrl.mockReset();
  });

  test("uses /api/v1/tasks on Vikunja v2.8+ and caches path across pages", async () => {
    mockRequestUrl
      .mockResolvedValueOnce({
        status: 200,
        json: [{ id: 1, title: "Task 1", done: false, priority: 0, project_id: 1 }],
        text: "",
        headers: { "x-pagination-total-pages": "2" },
      })
      .mockResolvedValueOnce({
        status: 200,
        json: [{ id: 2, title: "Task 2", done: false, priority: 0, project_id: 1 }],
        text: "",
        headers: { "x-pagination-total-pages": "2" },
      });

    const client = new VikunjaApiClient("https://vikunja.example.com", "tk_abc");
    const tasks = await client.fetchAllTasks();

    expect(tasks.map((t) => t.id)).toEqual([1, 2]);
    expect(mockRequestUrl).toHaveBeenCalledTimes(2);
    expect(mockRequestUrl.mock.calls[0][0].url).toBe(
      "https://vikunja.example.com/api/v1/tasks?page=1&per_page=100"
    );
    expect(mockRequestUrl.mock.calls[1][0].url).toBe(
      "https://vikunja.example.com/api/v1/tasks?page=2&per_page=100"
    );
  });

  test("falls back to /api/v1/tasks/all on 404 (Vikunja 0.24.x) and caches choice", async () => {
    mockRequestUrl
      .mockResolvedValueOnce({
        status: 404,
        json: { message: "Not Found" },
        text: "Not Found",
        headers: {},
      })
      .mockResolvedValueOnce({
        status: 200,
        json: [{ id: 10, title: "Legacy", done: false, priority: 0, project_id: 1 }],
        text: "",
        headers: { "x-pagination-total-pages": "1" },
      })
      .mockResolvedValueOnce({
        status: 200,
        json: [{ id: 11, title: "Legacy 2", done: false, priority: 0, project_id: 1 }],
        text: "",
        headers: { "x-pagination-total-pages": "1" },
      });

    const client = new VikunjaApiClient("https://vikunja.example.com", "tk_abc");
    const first = await client.fetchAllTasks();
    const second = await client.fetchAllTasks();

    expect(first.map((t) => t.id)).toEqual([10]);
    expect(second.map((t) => t.id)).toEqual([11]);
    expect(mockRequestUrl).toHaveBeenCalledTimes(3);
    expect(mockRequestUrl.mock.calls[0][0].url).toBe(
      "https://vikunja.example.com/api/v1/tasks?page=1&per_page=100"
    );
    expect(mockRequestUrl.mock.calls[1][0].url).toBe(
      "https://vikunja.example.com/api/v1/tasks/all?page=1&per_page=100"
    );
    expect(mockRequestUrl.mock.calls[2][0].url).toBe(
      "https://vikunja.example.com/api/v1/tasks/all?page=1&per_page=100"
    );

    client.updateCredentials("https://vikunja2.example.com", "tk_new");
    mockRequestUrl.mockResolvedValueOnce({
      status: 200,
      json: [{ id: 20, title: "New server", done: false, priority: 0, project_id: 1 }],
      text: "",
      headers: { "x-pagination-total-pages": "1" },
    });
    const third = await client.fetchAllTasks();
    expect(third.map((t) => t.id)).toEqual([20]);
    expect(mockRequestUrl.mock.calls[3][0].url).toBe(
      "https://vikunja2.example.com/api/v1/tasks?page=1&per_page=100"
    );
  });

  test("creates task relation via PUT /api/v1/tasks/:id/relations", async () => {
    mockRequestUrl.mockResolvedValueOnce({
      status: 201,
      json: { task_id: 21, other_task_id: 20, relation_kind: "parenttask" },
      text: "",
      headers: {},
    });

    const client = new VikunjaApiClient("https://vikunja.example.com", "tk_abc");
    await client.addTaskRelation(21, 20, "parenttask");

    expect(mockRequestUrl).toHaveBeenCalledTimes(1);
    expect(mockRequestUrl.mock.calls[0][0]).toMatchObject({
      url: "https://vikunja.example.com/api/v1/tasks/21/relations",
      method: "PUT",
      body: JSON.stringify({ other_task_id: 20, relation_kind: "parenttask" }),
    });
  });
});
