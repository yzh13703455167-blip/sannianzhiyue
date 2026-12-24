import { REALMS, type RealmLevel } from './realms';
import { realmStoryLabel } from './storyImages';

export interface RealmStory {
  id: string;
  major: string;
  range: string;
  title: string;
  /** 首页完整显示的一句经历总结，不截取长正文。 */
  brief: string;
  summary: string;
  place: string;
  insight: string;
  startIndex: number;
  endIndex: number;
  status: 'story' | 'transition';
  sharedContext?: string;
  /** Editorial metadata. Reader views use the story and narrative context. */
  boundaryNote?: string;
  /** 后续由用户提供配图；未提供时省略图片区域。 */
  imageSrc?: string;
}
// Public sample content. Entries are derived from the progression table.
const prompts = [
  '回想这次专注中最值得记住的一个细节，把它用自己的话写下来。',
  '合上笔记，试着复述刚学会的步骤。卡住的地方就是下次的起点。',
  '为下一段专注选一个小目标，先写出能立刻动手的第一步。',
  '起身活动一下，给自己留几分钟休息，再决定接下来要做什么。',
];
const stories: RealmStory[] = REALMS.map(level => ({
  id: level.id,
  major: level.major,
  range: realmStoryLabel(level),
  title: realmStoryLabel(level),
  brief: `已抵达第 ${level.index + 1} 阶`,
  summary: `累计经验达到 ${level.startExp}，解锁了「${realmStoryLabel(level)}」。`,
  place: '专注记录',
  insight: prompts[level.index % prompts.length]!,
  startIndex: level.index,
  endIndex: level.index,
  status: 'story',
}));

export const REALM_STORIES: readonly RealmStory[] = stories;
export function storyForLevel(level: RealmLevel): RealmStory | null {
  const story = REALM_STORIES.find(item => level.index >= item.startIndex && level.index <= item.endIndex);
  return story ?? null;
}
export function storiesForMajor(major: string): readonly RealmStory[] {
  return REALM_STORIES.filter(story => story.major === major);
}
