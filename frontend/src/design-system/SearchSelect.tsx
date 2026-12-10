import { Children, isValidElement, type SelectHTMLAttributes, type ReactElement, type ReactNode } from "react";
import { GlideSelectField } from "./GlideSelectField";

type Props = Omit<SelectHTMLAttributes<HTMLSelectElement>, "value" | "onChange" | "children" | "aria-invalid"> & {
  "aria-invalid"?: boolean | "true" | "false";
  value: string;
  onValueChange: (value: string) => void;
  children: ReactNode;
};

/** Search filters existing choices; only an explicit choice changes the stable value. */
export function SearchSelect({ value, onValueChange, children, id, disabled, required, className, title, ...props }: Props) {
  const choices = Children.toArray(children).filter((child): child is ReactElement<{value?: string; children?: ReactNode}> => isValidElement(child) && child.type === "option");
  const text = (child: ReactElement<{children?: ReactNode}>) => Children.toArray(child.props.children).filter((value): value is string | number => typeof value === "string" || typeof value === "number").map(String).join("");
  const placeholder = choices.find(child => !child.props.value);
  return <div className={className} title={title}>
    <GlideSelectField searchable required={required} id={id} disabled={disabled} value={value} onChange={onValueChange}
      ariaLabel={props["aria-label"] || ""} aria-describedby={props["aria-describedby"]} aria-invalid={props["aria-invalid"]}
      placeholder={placeholder ? text(placeholder) : "请选择"} menuWidth={340}
      options={choices.filter(child => !!child.props.value || !!value).map(child => ({value:child.props.value!,label:text(child)}))} />
  </div>;
}
