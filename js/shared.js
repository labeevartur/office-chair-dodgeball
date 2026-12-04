// Общие настройки для проектора и телефона
export const PEER_PREFIX = 'ocdb-v1-';
export const ROOM_ALPHABET = 'ABCDEFGHJKLMNPRSTUVWXYZ23456789';
export const DASH_COOLDOWN = 2000; // мс

export const COLORS = [
  '#ff3d7f', '#00b4ff', '#ffc400', '#2fd35a', '#a65bff', '#ff7a1a',
  '#00ccb0', '#ff4b4b', '#4f6bff', '#ff5fd2', '#8bd400', '#00a3c4',
  '#ff9f1c', '#c03cff', '#e6007e', '#1fc8ff', '#ffb000', '#6c5ce7',
  '#22c27a', '#ff6b6b'
];
export const SKINS = ['#ffd2b0', '#f1b78f', '#d99a6c', '#a86b45', '#ffe1cc', '#c98a5e'];

// Офисные персонажи: emoji для телефона, аксессуар для 3D
export const CHARACTERS = [
  { id: 'boss',   name: 'Начальник отдела', emoji: '👔', acc: 'tie' },
  { id: 'it',     name: 'Айтишник',        emoji: '🤓', acc: 'glasses' },
  { id: 'hr',     name: 'Эйчар',           emoji: '💁', acc: 'bun' },
  { id: 'acc',    name: 'Бухгалтер',       emoji: '🧮', acc: 'visor' },
  { id: 'intern', name: 'Стажёр',          emoji: '🧢', acc: 'cap' },
  { id: 'admin',  name: 'Сисадмин',        emoji: '🧔', acc: 'beard' },
  { id: 'design', name: 'Дизайнер',        emoji: '🎨', acc: 'beret' },
  { id: 'sales',  name: 'Продажник',       emoji: '📞', acc: 'headset' },
  { id: 'ceo',    name: 'Генеральный',     emoji: '👑', acc: 'crown' },
  { id: 'lawyer', name: 'Юрист',           emoji: '⚖️', acc: 'glasses' },
  { id: 'pm',     name: 'Проджект',        emoji: '📋', acc: 'headset' },
  { id: 'office', name: 'Офис-менеджер',   emoji: '☕', acc: 'bun' },
];

export const BOT_NAMES = [
  'Вася', 'Петя', 'Света', 'Игорь Петрович', 'Марина', 'Олег', 'Ксюша', 'Дима',
  'Галина Ивановна', 'Артём', 'Лена', 'Серёга', 'Юля', 'Михалыч', 'Аня', 'Кирилл',
  'Наташа', 'Стас', 'Вика', 'Женя'
];

export function makeRoomCode(len = 4) {
  let s = '';
  const a = new Uint32Array(len); crypto.getRandomValues(a);
  for (let i = 0; i < len; i++) s += ROOM_ALPHABET[a[i] % ROOM_ALPHABET.length];
  return s;
}

export function cleanRoom(s) {
  return (s || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
}

// STUN + публичные TURN-сервера PeerJS (UDP и TCP — для «строгих» офисных сетей)
export const PEER_OPTS = {
  debug: 1,
  config: {
    iceServers: [
      { urls: 'stun:stun.l.google.com:19302' },
      { urls: ['turn:eu-0.turn.peerjs.com:3478', 'turn:us-0.turn.peerjs.com:3478',
               'turn:eu-0.turn.peerjs.com:3478?transport=tcp', 'turn:us-0.turn.peerjs.com:3478?transport=tcp'],
        username: 'peerjs', credential: 'peerjsp' }
    ],
    sdpSemantics: 'unified-plan'
  }
};
