import type { ViewAnswer, ViewJob } from "../../shared/component-view-protocol.js";
import { fakeSealedWindow } from "../fake-sealed-window.test-helper.js";

/** A view's window with no page: a test asks and answers as its page would, or as it never does. */
export function fakeView(origin: string, respond: (request: Request) => Promise<Response>) {
  const fake = fakeSealedWindow<ViewJob>(origin, respond);
  const post = (id: string, body: string | ReadableStream<Uint8Array>) =>
    fake.post(`/result/${id}`, body);
  return {
    ...fake,
    post,
    answer: (job: ViewJob, answer: ViewAnswer) => post(job.id, JSON.stringify(answer)),
  };
}

/** See {@link fakeView}. */
export type FakeView = ReturnType<typeof fakeView>;
