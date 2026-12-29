import type { ColorValue } from "react-native";
import Svg, { Path } from "react-native-svg";
import { withUniwind } from "uniwind";

const ThemedPath = withUniwind(Path);

export function T3Wordmark(props: {
  readonly height: number;
  readonly color?: ColorValue;
  readonly colorClassName?: string;
}) {
  const aspectRatio = 94.3941 / 56.96;
  return (
    <Svg
      accessibilityLabel="pizzaTUI"
      height={props.height}
      width={props.height * aspectRatio}
      viewBox="15.5309 37 94.3941 56.96"
    >
      <ThemedPath
        d="M26.2 48.6C36 40.6 49 37 62.728 37C76.456 37 89.456 40.6 99.256 48.6C101.656 50.6 101.956 54 99.956 56.2C98.156 58.2 95.156 58.4 92.956 56.9C84.056 51 73.656 48.4 62.728 48.4C51.8 48.4 41.4 51 32.5 56.9C30.3 58.4 27.3 58.2 25.5 56.2C23.5 54 23.8 50.6 26.2 48.6ZM36.6 58.2C44.6 53.4 53.4 51.2 62.728 51.2C72.056 51.2 80.856 53.4 88.856 58.2C90.4 59.2 90.6 60.4 89.4 62L66.4 92.1C64.5 94.58 60.956 94.58 59.056 92.1L36.056 62C34.856 60.4 35.056 59.2 36.6 58.2ZM55.9 64C55.9 61.073 53.527 58.7 50.6 58.7C47.673 58.7 45.3 61.073 45.3 64C45.3 66.927 47.673 69.3 50.6 69.3C53.527 69.3 55.9 66.927 55.9 64ZM81.7 63.4C81.7 60.473 79.327 58.1 76.4 58.1C73.473 58.1 71.1 60.473 71.1 63.4C71.1 66.327 73.473 68.7 76.4 68.7C79.327 68.7 81.7 66.327 81.7 63.4ZM69.3 80.6C69.3 78.004 67.196 75.9 64.6 75.9C62.004 75.9 59.9 78.004 59.9 80.6C59.9 83.196 62.004 85.3 64.6 85.3C67.196 85.3 69.3 83.196 69.3 80.6ZM57.476 70.177C63.002 72.016 68.154 68.796 68.924 63.023C63.398 61.184 58.246 64.404 57.476 70.177Z"
        color={props.color}
        colorClassName={props.colorClassName}
        fill="currentColor"
      />
    </Svg>
  );
}
