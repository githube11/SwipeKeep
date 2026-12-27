import React, {
  useEffect, useState, useRef, useCallback, forwardRef, useImperativeHandle,
} from 'react';
import {
  View, Text, Image, Pressable, Animated, PanResponder, Dimensions,
  StyleSheet, FlatList, ActivityIndicator, Alert, StatusBar, BackHandler,
} from 'react-native';
import * as MediaLibrary from 'expo-media-library/legacy';
import * as Haptics from 'expo-haptics';
import { useVideoPlayer, VideoView } from 'expo-video';
import AsyncStorage from '@react-native-async-storage/async-storage';

const { width: W, height: H } = Dimensions.get('window');
const CARD_W = W - 40;
const CARD_H = Math.min(H * 0.6, CARD_W * 1.4);
const CAPTION_H = 54;
const THRESH = W * 0.28;

const C = {
  ink: '#0A0A10',
  plum: '#1C1B2B',
  paper: '#F5EDE0',
  paperDim: '#CFC5B4',
  frame: '#16151F',
  border: '#2B2A3F',
  keep: '#38C9B0',
  del: '#FF6B4A',
  text: '#F5EDE0',
  muted: '#9A93B8',
};
const SERIF = 'serif';

const shuffle = (arr) => {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
};

const fmtDate = (t) =>
  new Date(t).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });

const fmtDur = (s) => {
  const m = Math.floor(s / 60);
  const r = Math.round(s % 60);
  return `${m}:${r < 10 ? '0' : ''}${r}`;
};

async function loadAssets(filter) {
  const types =
    filter === 'photo' ? ['photo'] : filter === 'video' ? ['video'] : ['photo', 'video'];
  let all = [];
  let after;
  let more = true;
  while (more) {
    const r = await MediaLibrary.getAssetsAsync({ first: 500, after, mediaType: types });
    all = all.concat(r.assets);
    after = r.endCursor;
    more = r.hasNextPage;
  }
  return all;
}

function VideoMedia({ uri, muted }) {
  const player = useVideoPlayer(uri, (p) => {
    p.loop = true;
    p.muted = true;
    p.play();
  });
  useEffect(() => {
    player.muted = muted;
  }, [muted, player]);
  return (
    <VideoView
      player={player}
      style={StyleSheet.absoluteFill}
      contentFit="contain"
      nativeControls={false}
    />
  );
}

function Print({ asset, muted, onToggleMute, live }) {
  const isVideo = asset.mediaType === 'video';
  return (
    <View style={styles.print}>
      <View style={styles.photoArea}>
        {isVideo ? (
          live ? (
            <VideoMedia uri={asset.uri} muted={muted} />
          ) : (
            <View style={[StyleSheet.absoluteFill, styles.videoPlaceholder]} />
          )
        ) : (
          <>
            <Image source={{ uri: asset.uri }} style={StyleSheet.absoluteFill} blurRadius={30} />
            <Image
              source={{ uri: asset.uri }}
              style={StyleSheet.absoluteFill}
              resizeMode="contain"
            />
          </>
        )}
        {isVideo && live && (
          <Pressable style={styles.muteBtn} onPress={onToggleMute} hitSlop={10}>
            <Text style={styles.muteTxt}>{muted ? 'Sound off' : 'Sound on'}</Text>
          </Pressable>
        )}
      </View>
      <View style={styles.caption}>
        <Text style={styles.captionDate}>{fmtDate(asset.creationTime)}</Text>
        <Text style={styles.captionKind}>
          {isVideo ? `Video, ${fmtDur(asset.duration || 0)}` : 'Photo'}
        </Text>
      </View>
    </View>
  );
}

const SwipeCard = forwardRef(function SwipeCard({ asset, onDecide }, ref) {
  const pan = useRef(new Animated.ValueXY()).current;
  const [muted, setMuted] = useState(true);
  const decideRef = useRef(onDecide);
  decideRef.current = onDecide;
  const busyRef = useRef(false);

  const fling = (action) => {
    if (busyRef.current) return;
    busyRef.current = true;
    const dir = action === 'keep' ? 1 : -1;
    Animated.timing(pan, {
      toValue: { x: dir * W * 1.3, y: 30 },
      duration: 200,
      useNativeDriver: false,
    }).start(() => decideRef.current(action));
  };
  const flingRef = useRef(fling);
  flingRef.current = fling;
  useImperativeHandle(ref, () => ({ fling: (a) => flingRef.current(a) }));

  const springBack = () =>
    Animated.spring(pan, { toValue: { x: 0, y: 0 }, friction: 6, useNativeDriver: false }).start();

  const responder = useRef(
    PanResponder.create({
      onMoveShouldSetPanResponder: (_, g) =>
        Math.abs(g.dx) > 8 && Math.abs(g.dx) > Math.abs(g.dy),
      onPanResponderMove: Animated.event([null, { dx: pan.x, dy: pan.y }], {
        useNativeDriver: false,
      }),
      onPanResponderRelease: (_, g) => {
        if (g.dx > THRESH || (g.vx > 0.8 && g.dx > 40)) flingRef.current('keep');
        else if (g.dx < -THRESH || (g.vx < -0.8 && g.dx < -40)) flingRef.current('delete');
        else springBack();
      },
      onPanResponderTerminate: springBack,
    })
  ).current;

  const rotate = pan.x.interpolate({
    inputRange: [-W, 0, W],
    outputRange: ['-12deg', '0deg', '12deg'],
  });
  const keepO = pan.x.interpolate({ inputRange: [0, THRESH], outputRange: [0, 1], extrapolate: 'clamp' });
  const delO = pan.x.interpolate({ inputRange: [-THRESH, 0], outputRange: [1, 0], extrapolate: 'clamp' });

  return (
    <Animated.View
      {...responder.panHandlers}
      style={[
        styles.cardWrap,
        { transform: [{ translateX: pan.x }, { translateY: pan.y }, { rotate }] },
      ]}
    >
      <Print asset={asset} muted={muted} onToggleMute={() => setMuted((m) => !m)} live />
      <Animated.View style={[styles.stamp, styles.stampKeep, { opacity: keepO }]}>
        <Text style={[styles.stampTxt, { color: C.keep }]}>KEEP</Text>
      </Animated.View>
      <Animated.View style={[styles.stamp, styles.stampDel, { opacity: delO }]}>
        <Text style={[styles.stampTxt, { color: C.del }]}>DELETE</Text>
      </Animated.View>
    </Animated.View>
  );
});

function Chip({ label, active, onPress }) {
  return (
    <Pressable onPress={onPress} style={[styles.chip, active && styles.chipOn]}>
      <Text style={[styles.chipTxt, active && styles.chipTxtOn]}>{label}</Text>
    </Pressable>
  );
}

export default function App() {
  const [perm, requestPerm] = MediaLibrary.usePermissions();
  const [ready, setReady] = useState(false);
  const [filter, setFilter] = useState('all');
  const [queue, setQueue] = useState([]);
  const [trash, setTrash] = useState([]);
  const [history, setHistory] = useState([]);
  const [kept, setKept] = useState([]);
  const [deletedTotal, setDeletedTotal] = useState(0);
  const [loading, setLoading] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  const [screen, setScreen] = useState('swipe');
  const cardRef = useRef(null);
  const keptRef = useRef([]);
  const trashRef = useRef([]);
  const binIdsRef = useRef([]);
  const restoredRef = useRef(false);
  keptRef.current = kept;
  trashRef.current = trash;

  useEffect(() => {
    (async () => {
      try {
        const [[, k], [, d], [, b]] = await AsyncStorage.multiGet(['sk_kept', 'sk_deleted', 'sk_bin']);
        if (k) setKept(JSON.parse(k));
        if (d) setDeletedTotal(parseInt(d, 10) || 0);
        if (b) binIdsRef.current = JSON.parse(b);
      } catch (e) {}
      setReady(true);
    })();
  }, []);

  useEffect(() => {
    if (ready) AsyncStorage.setItem('sk_kept', JSON.stringify(kept)).catch(() => {});
  }, [kept, ready]);

  useEffect(() => {
    if (restoredRef.current) {
      AsyncStorage.setItem('sk_bin', JSON.stringify(trash.map((a) => a.id))).catch(() => {});
    }
  }, [trash]);

  useEffect(() => {
    if (!ready || !perm || !perm.granted) return;
    let cancelled = false;
    (async () => {
      setLoading(true);
      try {
        if (!restoredRef.current) {
          const everything = await loadAssets('all');
          if (cancelled) return;
          const saved = new Set(binIdsRef.current);
          const restored = everything.filter((a) => saved.has(a.id));
          trashRef.current = restored;
          setTrash(restored);
          restoredRef.current = true;
        }
        const all = await loadAssets(filter);
        if (cancelled) return;
        const skip = new Set([...keptRef.current, ...trashRef.current.map((a) => a.id)]);
        setQueue(shuffle(all.filter((a) => !skip.has(a.id))));
        setHistory([]);
      } catch (e) {
        Alert.alert('Could not load your gallery', String((e && e.message) || e));
      }
      if (!cancelled) setLoading(false);
    })();
    return () => {
      cancelled = true;
    };
  }, [ready, perm && perm.granted, filter, reloadKey]);

  const decide = useCallback(
    (action) => {
      const asset = queue[0];
      if (!asset) return;
      setQueue((q) => q.slice(1));
      setHistory((h) => [...h, { asset, action }]);
      if (action === 'keep') {
        setKept((k) => [...k, asset.id]);
        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
      } else {
        setTrash((t) => [asset, ...t]);
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(() => {});
      }
    },
    [queue]
  );

  const undo = () => {
    const last = history[history.length - 1];
    if (!last) return;
    setHistory((h) => h.slice(0, -1));
    if (last.action === 'keep') setKept((k) => k.filter((id) => id !== last.asset.id));
    else setTrash((t) => t.filter((a) => a.id !== last.asset.id));
    setQueue((q) => [last.asset, ...q]);
  };

  const restore = (asset) => {
    setTrash((t) => t.filter((a) => a.id !== asset.id));
    setQueue((q) => [asset, ...q]);
  };

  const deleteAll = async () => {
    if (!trash.length) return;
    const ids = trash.map((a) => a.id);
    let done = 0;
    try {
      for (let i = 0; i < ids.length; i += 1000) {
        const chunk = ids.slice(i, i + 1000);
        const ok = await MediaLibrary.deleteAssetsAsync(chunk);
        if (!ok) break;
        done += chunk.length;
      }
    } catch (e) {
      Alert.alert('Could not delete', String((e && e.message) || e));
    }
    if (done > 0) {
      const gone = new Set(ids.slice(0, done));
      const total = deletedTotal + done;
      setDeletedTotal(total);
      AsyncStorage.setItem('sk_deleted', String(total)).catch(() => {});
      setTrash((t) => t.filter((a) => !gone.has(a.id)));
      setHistory((h) => h.filter((x) => !(x.action === 'delete' && gone.has(x.asset.id))));
      if (done === ids.length) setScreen('swipe');
    }
  };

  const startOver = () => {
    setKept([]);
    AsyncStorage.removeItem('sk_kept').catch(() => {});
    keptRef.current = [];
    setReloadKey((n) => n + 1);
  };

  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (screen === 'trash') {
        setScreen('swipe');
        return true;
      }
      return false;
    });
    return () => sub.remove();
  }, [screen]);

  // ---------- Screens ----------
  if (!ready || perm === null) {
    return (
      <View style={[styles.root, styles.center]}>
        <ActivityIndicator color={C.paper} />
      </View>
    );
  }

  if (!perm || !perm.granted) {
    return (
      <View style={[styles.root, styles.center, { paddingHorizontal: 32 }]}>
        <StatusBar barStyle="light-content" backgroundColor={C.ink} />
        <Text style={styles.logo}>Swipe Keep</Text>
        <Text style={styles.body}>
          Allow access to your photos and videos so you can sort them one by one. Nothing leaves
          your phone.
        </Text>
        <Pressable style={styles.primary} onPress={requestPerm}>
          <Text style={styles.primaryTxt}>Allow access</Text>
        </Pressable>
        {perm && !perm.canAskAgain && (
          <Text style={[styles.body, { marginTop: 16, fontSize: 13 }]}>
            Access was blocked. Open Settings, Apps, Swipe Keep, Permissions, and allow Photos and
            videos.
          </Text>
        )}
      </View>
    );
  }

  if (screen === 'trash') {
    const TILE = (W - 40 - 16) / 3;
    return (
      <View style={styles.root}>
        <StatusBar barStyle="light-content" backgroundColor={C.ink} />
        <View style={styles.header}>
          <Pressable onPress={() => setScreen('swipe')} hitSlop={12}>
            <Text style={styles.link}>Back</Text>
          </Pressable>
          <Text style={styles.headTitle}>Bin ({trash.length})</Text>
          <View style={{ width: 40 }} />
        </View>
        {trash.length === 0 ? (
          <View style={[styles.center, { flex: 1 }]}>
            <Text style={styles.body}>The bin is empty.</Text>
          </View>
        ) : (
          <>
            <Text style={[styles.body, { marginHorizontal: 20, marginBottom: 10, fontSize: 13 }]}>
              Items stay here until you delete them. Tap one to put it back in the deck.
            </Text>
            <FlatList
              data={trash}
              keyExtractor={(a) => a.id}
              numColumns={3}
              contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 160 }}
              columnWrapperStyle={{ gap: 8, marginBottom: 8 }}
              renderItem={({ item }) => (
                <Pressable onPress={() => restore(item)}>
                  <Image source={{ uri: item.uri }} style={{ width: TILE, height: TILE, borderRadius: 8, backgroundColor: C.plum }} />
                  {item.mediaType === 'video' && (
                    <View style={styles.tileBadge}>
                      <Text style={styles.tileBadgeTxt}>Video</Text>
                    </View>
                  )}
                </Pressable>
              )}
            />
            <View style={styles.bottomBar}>
              <Pressable style={[styles.primary, { backgroundColor: C.del }]} onPress={deleteAll}>
                <Text style={[styles.primaryTxt, { color: C.ink }]}>
                  Empty bin: delete {trash.length} {trash.length === 1 ? 'item' : 'items'}
                </Text>
              </Pressable>
            </View>
          </>
        )}
      </View>
    );
  }

  const current = queue[0];
  const next = queue[1];

  return (
    <View style={styles.root}>
      <StatusBar barStyle="light-content" backgroundColor={C.ink} />
      <View style={styles.header}>
        <Text style={styles.logo}>Swipe Keep</Text>
        <Pressable onPress={() => setScreen('trash')} style={styles.trashBtn}>
          <Text style={styles.trashTxt}>Bin</Text>
          <View style={[styles.badge, trash.length === 0 && { backgroundColor: C.plum }]}>
            <Text style={styles.badgeTxt}>{trash.length}</Text>
          </View>
        </Pressable>
      </View>

      <View style={styles.chips}>
        <Chip label="All" active={filter === 'all'} onPress={() => setFilter('all')} />
        <Chip label="Photos" active={filter === 'photo'} onPress={() => setFilter('photo')} />
        <Chip label="Videos" active={filter === 'video'} onPress={() => setFilter('video')} />
      </View>

      <Text style={styles.stats}>
        {queue.length} left, {kept.length} kept, {deletedTotal} deleted
      </Text>

      <View style={styles.deck}>
        {loading ? (
          <View style={styles.center}>
            <ActivityIndicator color={C.paper} size="large" />
            <Text style={[styles.body, { marginTop: 12 }]}>Shuffling your gallery</Text>
          </View>
        ) : current ? (
          <>
            {next && (
              <View style={[styles.cardWrap, styles.peek]}>
                <Print asset={next} muted live={false} />
              </View>
            )}
            <SwipeCard key={current.id} ref={cardRef} asset={current} onDecide={decide} />
          </>
        ) : (
          <View style={[styles.center, { paddingHorizontal: 32 }]}>
            <Text style={styles.headTitle}>You have seen everything</Text>
            <Text style={[styles.body, { marginVertical: 12 }]}>
              {trash.length > 0
                ? `${trash.length} items are in the bin.`
                : 'Nothing left in the deck.'}
            </Text>
            {trash.length > 0 && (
              <Pressable style={styles.primary} onPress={() => setScreen('trash')}>
                <Text style={styles.primaryTxt}>Open the bin</Text>
              </Pressable>
            )}
            <Pressable style={{ marginTop: 18 }} onPress={startOver}>
              <Text style={styles.link}>Start over, include kept items</Text>
            </Pressable>
          </View>
        )}
      </View>

      <View style={styles.actions}>
        <Pressable
          style={[styles.small, history.length === 0 && { opacity: 0.35 }]}
          onPress={undo}
          disabled={history.length === 0}
        >
          <Text style={styles.smallTxt}>Undo</Text>
        </Pressable>
        <Pressable
          style={[styles.big, { backgroundColor: C.del }]}
          onPress={() => cardRef.current && cardRef.current.fling('delete')}
          disabled={!current || loading}
        >
          <Text style={[styles.bigTxt, { color: C.ink }]}>Delete</Text>
        </Pressable>
        <Pressable
          style={[styles.big, { backgroundColor: C.keep }]}
          onPress={() => cardRef.current && cardRef.current.fling('keep')}
          disabled={!current || loading}
        >
          <Text style={[styles.bigTxt, { color: C.ink }]}>Keep</Text>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: C.ink, paddingTop: (StatusBar.currentHeight || 30) + 6 },
  center: { alignItems: 'center', justifyContent: 'center' },
  header: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingHorizontal: 20, paddingBottom: 8,
  },
  logo: { color: C.paper, fontFamily: SERIF, fontStyle: 'italic', fontSize: 28 },
  headTitle: { color: C.paper, fontFamily: SERIF, fontSize: 22, textAlign: 'center' },
  link: { color: C.keep, fontSize: 15 },
  body: { color: C.muted, fontSize: 15, lineHeight: 22, textAlign: 'center' },
  trashBtn: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  trashTxt: { color: C.text, fontSize: 14 },
  badge: {
    minWidth: 24, height: 24, borderRadius: 12, paddingHorizontal: 6,
    backgroundColor: C.del, alignItems: 'center', justifyContent: 'center',
  },
  badgeTxt: { color: C.ink, fontWeight: '700', fontSize: 12 },
  chips: { flexDirection: 'row', gap: 8, paddingHorizontal: 20, marginTop: 4 },
  chip: { paddingHorizontal: 14, paddingVertical: 7, borderRadius: 16, backgroundColor: C.plum },
  chipOn: { backgroundColor: C.paper },
  chipTxt: { color: C.muted, fontSize: 13 },
  chipTxtOn: { color: C.ink, fontWeight: '600' },
  stats: { color: C.muted, fontSize: 12, paddingHorizontal: 20, marginTop: 10 },
  deck: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  cardWrap: { position: 'absolute', width: CARD_W, height: CARD_H },
  peek: { transform: [{ scale: 0.94 }, { translateY: 14 }], opacity: 0.7 },
  print: {
    flex: 1, backgroundColor: C.frame, borderRadius: 10, padding: 10, paddingBottom: 0,
    borderWidth: 1, borderColor: C.border,
    shadowColor: '#000', shadowOpacity: 0.6, shadowRadius: 18, shadowOffset: { width: 0, height: 10 },
    elevation: 14,
  },
  photoArea: { flex: 1, backgroundColor: '#000', overflow: 'hidden', borderRadius: 6 },
  videoPlaceholder: { backgroundColor: C.plum },
  caption: {
    height: CAPTION_H, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
  },
  captionDate: { color: C.paper, fontFamily: SERIF, fontStyle: 'italic', fontSize: 17 },
  captionKind: { color: C.muted, fontSize: 12 },
  muteBtn: {
    position: 'absolute', top: 10, right: 10, backgroundColor: 'rgba(10,10,16,0.75)',
    paddingHorizontal: 10, paddingVertical: 5, borderRadius: 12,
  },
  muteTxt: { color: C.paper, fontSize: 12 },
  stamp: {
    position: 'absolute', top: 36, borderWidth: 4, borderRadius: 8,
    paddingHorizontal: 12, paddingVertical: 4, backgroundColor: 'rgba(10,10,16,0.6)',
  },
  stampKeep: { left: 24, transform: [{ rotate: '-12deg' }], borderColor: C.keep },
  stampDel: { right: 24, transform: [{ rotate: '12deg' }], borderColor: C.del },
  stampTxt: { fontSize: 28, fontWeight: '800', letterSpacing: 2 },
  actions: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 14,
    paddingBottom: 44, paddingTop: 10,
  },
  big: {
    width: 110, height: 58, borderRadius: 29, alignItems: 'center', justifyContent: 'center',
  },
  bigTxt: { fontSize: 17, fontWeight: '700' },
  small: {
    width: 70, height: 46, borderRadius: 23, backgroundColor: C.plum,
    alignItems: 'center', justifyContent: 'center',
  },
  smallTxt: { color: C.text, fontSize: 14 },
  primary: {
    backgroundColor: C.keep, paddingHorizontal: 28, paddingVertical: 14, borderRadius: 26, marginTop: 18,
  },
  primaryTxt: { color: C.ink, fontWeight: '700', fontSize: 16 },
  bottomBar: {
    position: 'absolute', bottom: 0, left: 0, right: 0, paddingBottom: 44, paddingTop: 8,
    alignItems: 'center', backgroundColor: C.ink,
  },
  tileBadge: {
    position: 'absolute', left: 6, bottom: 6, backgroundColor: 'rgba(10,10,16,0.8)',
    paddingHorizontal: 6, paddingVertical: 2, borderRadius: 6,
  },
  tileBadgeTxt: { color: C.paper, fontSize: 10 },
});
