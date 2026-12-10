import userEvent from "@testing-library/user-event";
import { waitFor } from "@testing-library/react";

/** Use the visible picker; retain native selection for unrelated small selects. */
export async function selectChoice(control: HTMLElement, value: string | string[], user = userEvent) {
  if (control instanceof HTMLSelectElement) return user.selectOptions(control, value);
  if (typeof value !== "string") throw new Error("Search selection expects one stable ID");
  await user.click(control);
  const option = await waitFor(() => {
    const match = Array.from(document.querySelectorAll<HTMLElement>('[role="option"][data-value]')).find(row => row.dataset.value === value);
    if (!match) throw new Error(`Selection option ${value} is unavailable`);
    return match;
  });
  await user.click(option);
}
