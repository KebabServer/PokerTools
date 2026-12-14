import type { Pair, TrainerAction } from './compactTrainer.ts'
export const chipDenominations: readonly number[]
export const chipColors: readonly string[]
export const chipScales: readonly number[]
export function chipCounts(amount:number):number[]
export function trainerActionColor(action:TrainerAction):string
export type DisplayAction={name:string;to:boolean;amount:number|null;paid:number;percentage:number|null;color:string;original:string}
export function describeTrainerAction(action:TrainerAction,committed:Pair<number>,player:0|1,streetBase:number,startingPot:number,stack:number):DisplayAction
export function trainerTableAmounts(startingPot:number,committed:Pair<number>,streetBase:number):{settled:number;wagers:Pair<number>;total:number}
export function trainerSettlement(startingPot:number,committed:Pair<number>,winner:number,percent?:number,cap?:number):{prizes:Pair<number>;returned:Pair<number>;rake:number;gross:number;awards:Pair<number>}
export function trainerFeedbackBands(actions:TrainerAction[],mix:number[],inverted:boolean):{index:number;start:number;end:number}[]
