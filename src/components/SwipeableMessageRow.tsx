import { Ionicons } from "@expo/vector-icons";
import { useRef, useState } from "react";
import {
    Animated,
    PanResponder,
    StyleSheet,
    View,
} from "react-native";

interface SwipeableMessageRowProps {
    isMine: boolean;
    accentColor: string;
    onReply: () => void;
    children: React.ReactNode;
}

const TRIGGER_DISTANCE = 48;
const MAX_PULL = 68;

export function SwipeableMessageRow({
    isMine,
    accentColor,
    onReply,
    children,
}: SwipeableMessageRowProps) {
    const translateX = useRef(new Animated.Value(0)).current;
    const triggeredRef = useRef(false);
    const [armed, setArmed] = useState(false);

    const panResponder = useRef(
        PanResponder.create({
            onMoveShouldSetPanResponder: (_, gestureState) => {
                const { dx, dy } = gestureState;
                const horizontalIntent =
                    Math.abs(dx) > 10 && Math.abs(dx) > Math.abs(dy) * 1.4;
                if (!horizontalIntent) return false;
                return isMine ? dx < 0 : dx > 0;
            },
            onPanResponderGrant: () => {
                triggeredRef.current = false;
                setArmed(false);
            },
            onPanResponderMove: (_, gestureState) => {
                const raw = isMine
                    ? Math.max(-MAX_PULL, Math.min(0, gestureState.dx))
                    : Math.max(0, Math.min(MAX_PULL, gestureState.dx));

                translateX.setValue(raw);

                const reached = Math.abs(raw) >= TRIGGER_DISTANCE;
                if (reached !== triggeredRef.current) {
                    triggeredRef.current = reached;
                    setArmed(reached);
                }
            },
            onPanResponderRelease: () => {
                const shouldReply = triggeredRef.current;
                triggeredRef.current = false;
                setArmed(false);

                Animated.spring(translateX, {
                    toValue: 0,
                    useNativeDriver: true,
                    friction: 7,
                    tension: 180,
                }).start();

                if (shouldReply) {
                    onReply();
                }
            },
            onPanResponderTerminate: () => {
                triggeredRef.current = false;
                setArmed(false);
                Animated.spring(translateX, {
                    toValue: 0,
                    useNativeDriver: true,
                }).start();
            },
        }),
    ).current;

    const iconOpacity = translateX.interpolate({
        inputRange: isMine ? [-MAX_PULL, -18, 0] : [0, 18, MAX_PULL],
        outputRange: isMine ? [1, 0.35, 0] : [0, 0.35, 1],
        extrapolate: "clamp",
    });

    const iconScale = translateX.interpolate({
        inputRange: isMine ? [-MAX_PULL, -TRIGGER_DISTANCE, 0] : [0, TRIGGER_DISTANCE, MAX_PULL],
        outputRange: [1.12, 1, 0.75],
        extrapolate: "clamp",
    });

    return (
        <View style={styles.wrap}>
            <Animated.View
                pointerEvents="none"
                style={[
                    styles.iconSlot,
                    isMine ? styles.iconRight : styles.iconLeft,
                    { opacity: iconOpacity, transform: [{ scale: iconScale }] },
                ]}
            >
                <View
                    style={[
                        styles.iconBadge,
                        {
                            backgroundColor: armed ? accentColor : "transparent",
                            borderColor: accentColor,
                        },
                    ]}
                >
                    <Ionicons
                        name="arrow-undo"
                        size={15}
                        color={armed ? "#FFFFFF" : accentColor}
                    />
                </View>
            </Animated.View>

            <Animated.View
                {...panResponder.panHandlers}
                style={{ transform: [{ translateX }], alignSelf: isMine ? "flex-end" : "flex-start" }}
            >
                {children}
            </Animated.View>
        </View>
    );
}

const styles = StyleSheet.create({
    wrap: {
        position: "relative",
        justifyContent: "center",
        maxWidth: "100%",
    },
    iconSlot: {
        position: "absolute",
        top: 0,
        bottom: 0,
        justifyContent: "center",
        zIndex: 0,
    },
    iconLeft: { left: -34 },
    iconRight: { right: -34 },
    iconBadge: {
        width: 28,
        height: 28,
        borderRadius: 999,
        borderWidth: 1,
        alignItems: "center",
        justifyContent: "center",
    },
});