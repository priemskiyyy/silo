import type { Icon } from "@phosphor-icons/react";
import type React from "react";
import { iconTileStyles } from "src/styles/iconTileStyles";
import { match } from "ts-pattern";

type IconTileProps = {
  icon: Icon;
  size?: "regular" | "small";
};

export const IconTile: React.FunctionComponent<IconTileProps> = ({
  icon: TileIcon,
  size = "regular",
}) => (
  <span aria-hidden="true" className={iconTileStyles({ size })}>
    <TileIcon
      size={match(size)
        .with("regular", () => 18)
        .with("small", () => 15)
        .exhaustive()}
      weight="duotone"
    />
  </span>
);
