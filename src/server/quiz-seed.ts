import "server-only";

import { randomInt } from "node:crypto";

import { seeded } from "@/lib/quiz/build";

/** A different quiz on every visit. */
export const quizRandom = () => seeded(randomInt(2 ** 32));
