/**
 * Sistema de diseño Zensya. Importa todo desde "@/presentation/ui".
 * Guía: docs/rediseno/sistema-diseno.md · Vitrina: /dev/design-system
 */
export { Button, IconButton } from "./Button";
export type { ButtonProps, ButtonVariant, ButtonSize, IconButtonProps } from "./Button";
export { Field, Input, Textarea } from "./Field";
export { DateField } from "./DateField";
export { FileButton } from "./FileButton";
export { Switch } from "./Switch";
export type { DateFieldProps } from "./DateField";
export { Chip, ActionChip, Badge, CountBadge } from "./Chip";
export type { BadgeTone } from "./Chip";
export { Card, CardHeader, KpiCard, ProgressBar } from "./Card";
export { EmptyState, ErrorState, SERVER_ERROR_TEXT, Skeleton, SkeletonRows, AsyncContent } from "./States";
export type { AsyncStatus } from "./States";
export { Table, List, ListRow, Avatar } from "./Data";
export type { Column } from "./Data";
export { SidePanel, DraftNotice } from "./SidePanel";
export { MoreMenu } from "./MoreMenu";
export type { MoreItem } from "./MoreMenu";
export { useDraft } from "./useDraft";
export { Stepper } from "./Stepper";
export type { Step } from "./Stepper";
export { CommandPalette, SearchTrigger } from "./CommandPalette";
export type { CommandItem } from "./CommandPalette";
export { NavItem, NavGroup, SidebarWidget, MobileTabBar, ThemeToggle } from "./Nav";
export type { TabItem } from "./Nav";
export { CountUp, SuccessCheck, CompleteToggle, formatCLP } from "./Celebrate";
export { cn, normalizeText } from "./cn";
// Componentes existentes que siguen siendo parte del sistema (reestilizados con tokens):
export { default as Select } from "@/presentation/common/Select";
export type { SelectOption, SelectProps } from "@/presentation/common/Select";
export { useConfirm, useAlert, usePrompt, useToast } from "@/presentation/common/dialogs";
