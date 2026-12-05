import type { Locale } from "@/lib/i18n";

export interface AppErrorCopy {
  eyebrow: string;
  title: string;
  description: string;
  retry: string;
  dashboard: string;
  reference: string;
}

/** Non-sensitive, localized copy for the application error boundary. */
export function appErrorCopy(locale: Locale): AppErrorCopy {
  if (locale === "en") {
    return {
      eyebrow: "UNEXPECTED ERROR",
      title: "Something went wrong.",
      description:
        "Your request could not be completed. Your data is safe. You can try again or return to the Command Center.",
      retry: "Try again",
      dashboard: "Return to Command Center",
      reference: "Reference",
    };
  }

  return {
    eyebrow: "BEKLENMEYEN HATA",
    title: "Bir şeyler ters gitti.",
    description:
      "İşleminiz tamamlanamadı. Verileriniz korunuyor. Sayfayı yeniden deneyebilir ya da yönetim merkezine dönebilirsiniz.",
    retry: "Yeniden dene",
    dashboard: "Yönetim merkezine dön",
    reference: "Referans",
  };
}
