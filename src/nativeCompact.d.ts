import type { NativeRules, Portable } from './compactTrainer.ts'
export function reconstructNativeFlop(input: {
  rules: NativeRules; iteration: number; algorithm: number; scalars: number;
  readRegret: (index:number)=>number; readAverage: (index:number)=>number;
  decisions?: Portable['decisions']
}): Portable
