import type { Locale } from '../types';
import { en } from './en';
import { nl, type Messages } from './nl';
import { ru } from './ru';
import { uk } from './uk';

export type { Messages };

export const DICTIONARIES: Record<Locale, Messages> = { nl, en, ru, uk };

export const messagesFor = (locale: Locale): Messages => DICTIONARIES[locale];
