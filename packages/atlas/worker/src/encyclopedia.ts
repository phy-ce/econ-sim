import { encyclopediaBook } from '@econ/sim';
import type { EncBook, EncLang } from '@econ/sim';

/**
 * 규칙 사전을 연다: 보고 있는 언어의 글 파일만 받아 셈과 합친다. 사전 창을 열 때 부른다 (게임 시작 때 부르지 않는다).
 * 글 파일은 tools/bundle.mjs 가 dist 에 둔다. 숫자는 sim 의 fillText, 지금 게임의 값은 entry.live.run(world, ctx) 로 낸다.
 */
export async function loadEncyclopedia(lang: EncLang): Promise<EncBook> {
  const file = `encyclopedia.${lang}.json`;
  const response = await fetch(file);
  if (!response.ok) throw new Error(`${file}: ${response.status}`);
  return encyclopediaBook(await response.json(), lang);
}
