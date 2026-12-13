export type InboxItemDto = Readonly<{
  id: string;
  title: string;
  createdAt: string;
  readAt?: string;
}>;
