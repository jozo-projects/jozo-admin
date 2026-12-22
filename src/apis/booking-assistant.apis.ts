import http from "@/utils/http";

export type AssistantFaq = {
  id: string;
  question: string;
  keywords: string[];
  answer: string;
  enabled: boolean;
};

export type AssistantConfig = { enabled: boolean; faqs: AssistantFaq[] };

export type AssistantDashboard = {
  environmentEnabled: boolean;
  config: AssistantConfig;
  stats: {
    todayMessages: number;
    monthMessages: number;
    todayBookings: number;
    monthBookings: number;
    monthAiCalls: number;
    spentMicroUsd: number;
    budgetMicroUsd: number;
    limitPerDay: number;
  };
};

export const bookingAssistantApis = {
  getDashboard: async () =>
    (await http.get<AssistantDashboard>("/booking-assistant/admin")).data,
  updateConfig: async (config: AssistantConfig) => {
    await http.put("/booking-assistant/admin/config", config);
  },
};
