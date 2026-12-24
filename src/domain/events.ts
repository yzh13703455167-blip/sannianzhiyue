import type { ActionType } from './records';
import type { PromotionResult } from './realm';

/** 一次点击产生的完整反馈事件（用于驱动动画，不进入存档） */
export interface TrainEvent {
  /** 与记录 id 相同，用于重放动画的 key */
  id: string;
  /** 触发这次事件的按钮 id */
  buttonId: string;
  type: ActionType;
  words: number;
  expGain: number;
  beforeExp: number;
  afterExp: number;
  promotion: PromotionResult;
  /** 本次操作对应的动画时长（毫秒） */
  animMs: number;
  at: number;
}
