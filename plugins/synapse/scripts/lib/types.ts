export interface DemandItem {
  ref: string; // e.g. "owner/repo#123", the stable identifier for the item
  title: string;
  body: string;
  comments: string[];
  url: string;
}

export interface DemandSource {
  resolveOne(ref: string): Promise<DemandItem>;
  resolveMany(query: string): Promise<DemandItem[]>;
}
