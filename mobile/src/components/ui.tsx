import { colors, radius, spacing } from "@/lib/theme";
import type { ReactNode } from "react";
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  View,
  type StyleProp,
  type ViewStyle,
} from "react-native";

export function Card({
  children,
  style,
}: {
  children: ReactNode;
  style?: StyleProp<ViewStyle>;
}) {
  return <View style={[styles.card, style]}>{children}</View>;
}

export function SectionTitle({
  title,
  description,
}: {
  title: string;
  description?: string;
}) {
  return (
    <View style={styles.sectionTitle}>
      <Text style={styles.h2}>{title}</Text>
      {description ? <Text style={styles.hint}>{description}</Text> : null}
    </View>
  );
}

export function Badge({
  label,
  tone = "blue",
}: {
  label: string;
  tone?: "blue" | "yellow" | "muted" | "white";
}) {
  return (
    <View style={[styles.badge, badgeTones[tone]]}>
      <Text style={[styles.badgeText, badgeTextTones[tone]]}>{label}</Text>
    </View>
  );
}

export function Button({
  label,
  onPress,
  variant = "primary",
  disabled,
  busy,
  style,
}: {
  label: string;
  onPress: () => void;
  variant?: "primary" | "outline" | "ghost" | "danger";
  disabled?: boolean;
  busy?: boolean;
  style?: StyleProp<ViewStyle>;
}) {
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled || busy}
      style={({ pressed }) => [
        styles.button,
        buttonVariants[variant],
        (disabled || busy) && styles.buttonDisabled,
        pressed && !disabled ? styles.buttonPressed : null,
        style,
      ]}
    >
      {busy ? (
        <ActivityIndicator size="small" color={variant === "primary" ? "#fff" : colors.blue} />
      ) : (
        <Text style={[styles.buttonText, buttonTextVariants[variant]]}>
          {label}
        </Text>
      )}
    </Pressable>
  );
}

export function Loading({ label }: { label: string }) {
  return (
    <View style={styles.loading}>
      <ActivityIndicator color={colors.blue} />
      <Text style={styles.hint}>{label}</Text>
    </View>
  );
}

export function EmptyState({
  title,
  description,
  children,
}: {
  title: string;
  description: string;
  children?: ReactNode;
}) {
  return (
    <Card style={styles.empty}>
      <Text style={styles.emptyTitle}>{title}</Text>
      <Text style={[styles.hint, styles.center]}>{description}</Text>
      {children ? <View style={styles.emptyAction}>{children}</View> : null}
    </Card>
  );
}

export function InfoRow({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.infoRow}>
      <Text style={styles.infoLabel}>{label}</Text>
      <Text style={styles.infoValue}>{value}</Text>
    </View>
  );
}

const badgeTones: Record<string, ViewStyle> = {
  blue: { backgroundColor: colors.blueSoft },
  yellow: { backgroundColor: colors.yellow },
  muted: { backgroundColor: "#eef1f7" },
  white: { backgroundColor: "rgba(255,255,255,0.18)" },
};

const badgeTextTones: Record<string, { color: string }> = {
  blue: { color: colors.blueDark },
  yellow: { color: colors.blueDeep },
  muted: { color: colors.muted },
  white: { color: "#ffffff" },
};

const buttonVariants: Record<string, ViewStyle> = {
  primary: { backgroundColor: colors.blue },
  outline: { backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border },
  ghost: { backgroundColor: "transparent" },
  danger: { backgroundColor: "#fdecea", borderWidth: 1, borderColor: "#f3c6c0" },
};

const buttonTextVariants: Record<string, { color: string }> = {
  primary: { color: "#ffffff" },
  outline: { color: colors.blueDark },
  ghost: { color: colors.muted },
  danger: { color: colors.danger },
};

const styles = StyleSheet.create({
  card: {
    backgroundColor: colors.card,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.lg,
  },
  sectionTitle: { marginBottom: spacing.sm },
  h2: { fontSize: 17, fontWeight: "700", color: colors.ink },
  hint: { fontSize: 12, color: colors.muted, lineHeight: 17, marginTop: 2 },
  badge: {
    alignSelf: "flex-start",
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  badgeText: { fontSize: 11, fontWeight: "600" },
  button: {
    borderRadius: radius.md,
    paddingVertical: 12,
    paddingHorizontal: spacing.lg,
    alignItems: "center",
    justifyContent: "center",
  },
  buttonPressed: { opacity: 0.85 },
  buttonDisabled: { opacity: 0.5 },
  buttonText: { fontSize: 14, fontWeight: "600" },
  loading: { alignItems: "center", gap: spacing.sm, paddingVertical: 48 },
  empty: { alignItems: "center", paddingVertical: 32 },
  emptyTitle: { fontSize: 15, fontWeight: "700", color: colors.ink },
  center: { textAlign: "center" },
  emptyAction: { marginTop: spacing.lg, alignSelf: "stretch" },
  infoRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: spacing.md,
    paddingVertical: 6,
  },
  infoLabel: { fontSize: 13, color: colors.muted },
  infoValue: { fontSize: 13, fontWeight: "600", color: colors.ink },
});
