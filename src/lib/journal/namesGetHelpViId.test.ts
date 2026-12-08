// @vitest-environment node
import { describe, expect, it } from "vitest";
import getHelpLabel from "../../../content/contracts/get-help-label.json";
import { namesGetHelp } from "./reflect";

// Decision 124: a reflection that names the help button shows the button. The reply is in the entry's language, so
// every label in get-help-label.json counts; vi and id joined the contract with app #357 (62b3127b).
describe("a vi or id reflection naming the help button counts (get-help-label.json)", () => {
  const labels = getHelpLabel.labels as Record<string, string>;

  it("the contract has the vi and id labels, as the web's meGetHelpNow", () => {
    expect(labels.vi).toBe("Bạn muốn nói chuyện với ai đó?");
    expect(labels.id).toBe("Ingin bicara dengan seseorang?");
  });

  it("vi: a reply naming the button counts", () => {
    expect(namesGetHelp(`Nếu bạn cần, hãy nhấn "${labels.vi}" ngay bây giờ.`)).toBe(true);
    expect(namesGetHelp("Cảm ơn bạn đã chia sẻ hôm nay.")).toBe(false);
  });

  it("id: a reply naming the button counts", () => {
    expect(namesGetHelp(`Kalau perlu, ketuk "${labels.id}" sekarang.`)).toBe(true);
    expect(namesGetHelp("Terima kasih sudah berbagi hari ini.")).toBe(false);
  });
});
