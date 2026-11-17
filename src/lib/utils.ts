import { clsx, type ClassValue } from "clsx"
import { extendTailwindMerge } from "tailwind-merge"

// Accepts any suffix, for tw-animate-css utilities with a free numeric scale
// (zoom-in-75, fade-out-0, ...).
const anyValue = () => true

// Teach tailwind-merge our custom utilities, so a class passed through cn()
// replaces a component's built-in one instead of both surviving and the
// stylesheet order picking the winner:
//  - font-size: the type-scale tokens. Otherwise `text-body` reads as a colour
//    and won't replace text-sm.
//  - rounded: the radius tokens. Otherwise `rounded-card` won't replace
//    `rounded-xl`.
//  - zoom/fade: tw-animate-css utilities, which tailwind-merge doesn't know.
const twMerge = extendTailwindMerge<"zoom-in" | "zoom-out" | "fade-in" | "fade-out">({
  extend: {
    classGroups: {
      "font-size": [
        {
          text: [
            "page-heading",
            "dialog-heading",
            "panel-heading",
            "body",
            "button",
            "label",
            "helper",
            "eyebrow",
          ],
        },
      ],
      rounded: [{ rounded: ["card", "input", "badge", "pill", "circle"] }],
      "zoom-in": [{ "zoom-in": [anyValue] }],
      "zoom-out": [{ "zoom-out": [anyValue] }],
      "fade-in": [{ "fade-in": [anyValue] }],
      "fade-out": [{ "fade-out": [anyValue] }],
    },
  },
})

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}
