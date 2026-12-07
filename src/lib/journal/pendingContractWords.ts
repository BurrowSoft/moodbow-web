import toolbox from "../../../content/contracts/toolbox.json";
import yourWeek from "../../../content/contracts/your-week.json";

// Tests only. content/contracts/* come from the app repo and have no vi or id rows until the app's V2/V3
// (decision 273). Until then the web's own vi and id words are checked against these lists, which the
// contract rows must then cover. Once the contract has a language, its row wins.
const PENDING_DIAGNOSIS: Record<string, string[]> = {
  vi: ["trầm cảm", "lo âu", "rối loạn", "lưỡng cực", "triệu chứng"],
  id: ["depresi", "cemas", "gangguan", "bipolar", "gejala"],
};
const PENDING_CLAIMS: Record<string, string[]> = {
  vi: ["bình tĩnh", "lo âu", "căng thẳng", "hoảng loạn", "chữa lành", "trị liệu", "điều trị", "bài tập", "triệu chứng"],
  id: ["tenang", "cemas", "stres", "panik", "sembuh", "terapi", "pengobatan", "latihan", "gejala"],
};

export const diagnosisWords = (l: string): string[] => (yourWeek.diagnosisWords as Record<string, string[]>)[l] ?? PENDING_DIAGNOSIS[l];
export const claimWords = (l: string): string[] => (toolbox.claimWords as Record<string, string[]>)[l] ?? PENDING_CLAIMS[l];
