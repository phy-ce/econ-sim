// 언어마다 글과 셈을 합친 사전. 이 사이트는 두 언어를 다 싣는다 (검색이 두 언어를 본다)
import { encyclopediaBook } from '@econ/sim';
import type { EncBook } from '@econ/sim';
import en from '../../sim/text/encyclopedia.en.json';
import ko from '../../sim/text/encyclopedia.ko.json';
import type { Lang } from './strings';

export const BOOKS: Record<Lang, EncBook> = { ko: encyclopediaBook(ko, 'ko'), en: encyclopediaBook(en, 'en') };
