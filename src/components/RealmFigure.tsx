import { REALMS } from '../data/realms';
import { avatarFor } from '../domain/avatar';
import { themeForMajor } from '../domain/theme';
import { CultivatorAvatar } from './CultivatorAvatar';

interface Props {
  major: string;
  /** 未解锁：压暗，但仍然是同一套人物 */
  muted?: boolean;
}

/**
 * 图鉴里的人物：直接复用主界面那套修炼者（同一份 SVG 与异象），
 * 只是取该大境界中段的形态、关掉动画，保证「图鉴里的人 = 主界面的人」。
 */
export function RealmFigure({ major, muted = false }: Props) {
  const levels = REALMS.filter((level) => level.major === major);
  const level = levels[Math.min(levels.length - 1, Math.floor(levels.length / 2))] ?? levels[0]!;
  const visual = avatarFor(level);
  const theme = themeForMajor(major);

  return (
    <span className={`realm-figure${muted ? ' is-muted' : ''}`}>
      <CultivatorAvatar
        visual={visual}
        theme={theme}
        absorbKey={0}
        absorbMs={1}
        breakKey={null}
        breakKind={null}
        breakMs={0}
        ascended={false}
        reduced
      />
    </span>
  );
}
