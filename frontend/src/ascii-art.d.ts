import type { DetailedHTMLProps, HTMLAttributes } from "react";

type AsciiArtProps = DetailedHTMLProps<HTMLAttributes<HTMLElement>, HTMLElement> & {
  piece: string;
  size?: string | number;
  speed?: string | number;
  look?: string;
  chars?: string;
  bg?: string;
  all?: boolean;
  mono?: boolean;
  still?: boolean;
};

declare module "react" {
  namespace JSX {
    interface IntrinsicElements {
      "ascii-art": AsciiArtProps;
    }
  }
}
