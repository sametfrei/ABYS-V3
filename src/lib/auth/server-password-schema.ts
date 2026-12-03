import { passwordSchema } from "@/lib/password-policy";
import { isKnownDemoPassword } from "@/lib/demo/tais/constants";

/**
 * Sunucu tarafı parola şeması (M8): ortak politika + herkesçe bilinen demo
 * parolasının hiçbir yoldan (kullanıcı oluşturma, yönetici sıfırlama, ilk
 * kurulum) atanamaması. İstemci bileşenleri `passwordSchema`yı kullanmaya
 * devam eder; bilinen değer istemci paketine girmez.
 */
export const serverPasswordSchema = passwordSchema.refine((value) => !isKnownDemoPassword(value), {
  message: "bu parola herkesçe bilinen bir demo parolasıdır; başka bir parola seçin",
});
export { isKnownDemoPassword };
