import type {RealmLevel} from './realms';
import {storyForLevel} from './realmStories';
import {imagesForLevel,realmStoryLabel} from './storyImages';

export interface StoryNarrative {
  title: string;
  place: string;
  paragraphs: string[];
  imageAlt: string;
  /** Explicit user-supplied dialogue, separate from the stage summary. */
  quote?: string;
  quoteSpeaker?: string;
  references: string[];
}
export function narrativeForLevel(level:RealmLevel,imageId?:string):StoryNarrative|null {
  const story=storyForLevel(level);
  if(!story)return null;
  const image=imagesForLevel(level).find(image=>image.id===imageId);
  return {
    title:story.title, place:story.place, paragraphs:[story.summary],
    imageAlt:image?.caption || realmStoryLabel(level), references:[],
  };
}
