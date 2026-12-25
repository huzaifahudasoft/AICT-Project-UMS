'use client';
import { createContext, useContext, type ReactNode } from 'react';
import { campusTimeZone } from './index';

const TimeZone = createContext(campusTimeZone);
export function TimeZoneProvider({ value, children }: { value: string; children: ReactNode }) {
  return <TimeZone value={value}>{children}</TimeZone>;
}
export function useTimeZone() {
  return useContext(TimeZone);
}

export function timeZoneLabel(timeZone: string) {
  return timeZone === 'Asia/Karachi' ? 'Karachi' : timeZone;
}
