import type { DistrictId } from "../entities/types.ts";

export type MissionStepType =
  | "goToLocation"
  | "pickUpItem"
  | "driveVehicleTo"
  | "deliverItem"
  | "eliminateTarget"
  | "escapeWantedLevel"
  | "survive"
  | "takePhoto";

export interface MissionStepDef {
  type: MissionStepType;
  label: string;
  tx?: number;
  ty?: number;
  radiusTiles?: number;
  itemLabel?: string;
  targetName?: string;
  hp?: number;
  armed?: boolean;
  targetStars?: number;
  durationSec?: number;
  grantStars?: number;
}

export interface MissionDefinition {
  id: string;
  title: string;
  giver: string;
  district: DistrictId;
  description: string;
  prerequisites: {
    minReputation?: number;
    completedMissions?: string[];
  };
  timeLimit?: number;
  failConditions: string[];
  reward: {
    cash: number;
    reputation: number;
  };
  steps: MissionStepDef[];
}

export interface MissionTargetEntity {
  id: number;
  name: string;
  x: number;
  y: number;
  hp: number;
  maxHp: number;
  armed: boolean;
  fireCooldown: number;
}

export interface MissionObjectiveView {
  missionId: string;
  title: string;
  giver: string;
  stepIndex: number;
  totalSteps: number;
  description: string;
  targetX: number | null;
  targetY: number | null;
  timeRemainingSec: number | null;
  isPickupStep: boolean;
}
