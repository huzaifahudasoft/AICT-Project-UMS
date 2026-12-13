export type WeeklyClassDto = Readonly<{
  offeringId: string;
  roomId: string;
  weekday: number;
  startMin: number;
  endMin: number;
}>;
