import { expect, it } from 'vitest';
import { REALMS } from './realms';
import { storyForLevel } from './realmStories';
import { stageForLevel } from './realmGallery';
import { narrativeForLevel } from './storyNarratives';
import { imagesForLevel, readableLevelIndex } from './storyImages';

it('每一阶都有可独立阅读的本地记录，无需访问图床或云端', () => {
  for (const level of REALMS) {
    expect(storyForLevel(level)?.id).toBe(level.id);
    expect(stageForLevel(level).major).toBe(level.major);
    expect(narrativeForLevel(level)?.paragraphs[0]).toContain(String(level.startExp));
    expect(imagesForLevel(level)).toEqual([]);
    expect(readableLevelIndex(level.index + 1, level.index)).toBe(level.index);
  }
});
