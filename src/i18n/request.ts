import { hasLocale } from "next-intl";
import { getRequestConfig } from "next-intl/server";
import { releasedMessages } from "./releasedMessages";
import { routing } from "./routing";

export default getRequestConfig(async ({ requestLocale }) => {
  const requested = await requestLocale;
  const locale = hasLocale(routing.locales, requested) ? requested : routing.defaultLocale;
  return {
    locale,
    messages: releasedMessages((await import(`../messages/${locale}.json`)).default),
  };
});
