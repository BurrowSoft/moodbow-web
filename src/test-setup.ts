import "@testing-library/jest-dom/vitest";
import { vi } from "vitest";

// The typo rule's part of the word list never arrives in the tests of the pages (they stand in for
// fetch themselves). useWordCheck.test.tsx and LettersEditor.typos.test.tsx bring their own.
vi.mock("@/lib/safety/typosFile", () => ({ fetchTypos: () => new Promise(() => {}) }));
