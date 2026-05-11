export type MissionScoringInput = {
  raiseStage: string | null;
  targetIndustries: string[];
  targetGeographies: string[];
  targetMinTicket: number | null;
  targetMaxTicket: number | null;
};

export type InvestorScoringInput = {
  stages: string[];
  industryFocus: string[];
  geoFocus: string[];
  minTicketEur: number | null;
  maxTicketEur: number | null;
};

export type ScoreBreakdown = {
  stage: number;
  industry: number;
  geo: number;
  ticket: number;
  semantic: number;
  total: number;
};

export type Tier = 1 | 2 | 3;

export function scoreStage(missionStage: string | null, investorStages: string[]): number {
  if (missionStage === null) return 12.5;
  return investorStages.includes(missionStage) ? 25 : 0;
}

export function scoreIndustry(missionIndustries: string[], investorIndustries: string[]): number {
  if (missionIndustries.length === 0) return 12.5;
  if (investorIndustries.length === 0) return 0;
  const set = new Set(investorIndustries);
  const inter = missionIndustries.filter((x) => set.has(x)).length;
  return Math.min(25, (25 * inter) / missionIndustries.length);
}

export function scoreGeo(missionGeos: string[], investorGeos: string[]): number {
  if (missionGeos.length === 0) return 7.5;
  const set = new Set(investorGeos);
  return missionGeos.some((x) => set.has(x)) ? 15 : 0;
}

export function scoreTicket(
  mission: { min: number | null; max: number | null },
  investor: { min: number | null; max: number | null },
): number {
  const { min: mMin, max: mMax } = mission;
  const { min: iMin, max: iMax } = investor;
  if (mMin === null && mMax === null) return 10;
  if (iMin === null || iMax === null) return 0;

  const fitsInside =
    mMin !== null && mMax !== null && iMin >= mMin && iMax <= mMax;
  if (fitsInside) return 20;

  const overlaps =
    (mMin === null || iMax >= mMin) && (mMax === null || iMin <= mMax);
  if (overlaps) return 15;

  if (mMax !== null && iMin > mMax && (iMin - mMax) / mMax < 0.5) return 10;
  if (mMin !== null && iMax < mMin && (mMin - iMax) / mMin < 0.5) return 10;
  return 0;
}

export function scoreSemantic(cosineSimilarity: number): number {
  return 15 * Math.max(0, cosineSimilarity);
}

export function computeTier(score: number): Tier | null {
  if (score >= 75) return 1;
  if (score >= 60) return 2;
  if (score >= 45) return 3;
  return null;
}

export function scoreCandidate(input: {
  mission: MissionScoringInput;
  investor: InvestorScoringInput;
  cosineSimilarity: number;
}): ScoreBreakdown {
  const stage = scoreStage(input.mission.raiseStage, input.investor.stages);
  const industry = scoreIndustry(input.mission.targetIndustries, input.investor.industryFocus);
  const geo = scoreGeo(input.mission.targetGeographies, input.investor.geoFocus);
  const ticket = scoreTicket(
    { min: input.mission.targetMinTicket, max: input.mission.targetMaxTicket },
    { min: input.investor.minTicketEur, max: input.investor.maxTicketEur },
  );
  const semantic = scoreSemantic(input.cosineSimilarity);
  const total = stage + industry + geo + ticket + semantic;
  return { stage, industry, geo, ticket, semantic, total };
}
