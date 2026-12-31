import { useState } from "react";
import { SelectField } from "@/ui/field";
import { chosenLook, LOOKS, wear, type Look } from "@/ui/look";
import styles from "./settings.module.css";

const NAMES: Record<Look, string> = { device: "Same as this computer", light: "Light", dark: "Dark" };

export function LookPart() {
  const [look, setLook] = useState(chosenLook);
  const choose = (value: string) => {
    const next = LOOKS.find((one) => one === value) ?? "device";
    wear(next);
    setLook(next);
  };
  return (
    <section className={styles.part}>
      <h2>Look</h2>
      <div className={styles.form}>
        <SelectField label="Light or dark" value={look} onChange={({ target }) => choose(target.value)}>
          {LOOKS.map((one) => (
            <option key={one} value={one}>
              {NAMES[one]}
            </option>
          ))}
        </SelectField>
      </div>
    </section>
  );
}
