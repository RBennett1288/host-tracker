"use client";

/** "Are you sure?", in the app's own box. Phones can quietly block the browser's one, and then the button looks broken. */
export function ask(question: string): Promise<boolean> {
  return new Promise((answer) => {
    const box = document.createElement("dialog"), text = document.createElement("p"), row = document.createElement("div");
    const button = (label: string, className: string, value: string) => {
      const b = Object.assign(document.createElement("button"), { type: "button", textContent: label, className });
      b.onclick = () => box.close(value);
      row.append(b);
      return b;
    };
    box.className = "ask";
    text.id = "ask-q";
    text.textContent = question;
    box.setAttribute("aria-labelledby", text.id);
    const verb = question.split(" ")[0];
    button(["Delete", "Remove", "Skip", "Hide"].includes(verb) ? verb : "Yes", "go", "yes");
    const no = button("Cancel", "soft", "");
    box.onclick = (e) => { if (e.target === box) box.close(""); }; // tapped outside it
    box.onclose = () => { box.remove(); answer(box.returnValue === "yes"); };
    box.append(text, row);
    document.body.append(box);
    box.showModal();
    no.focus();
  });
}
