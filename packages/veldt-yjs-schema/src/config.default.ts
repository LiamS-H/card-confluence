import type { ConfigSerialized } from './config';

export const defaultConfig: ConfigSerialized = {
	templates: {
		default: {
			title: 'default',
			template: `domain [order:cmc]
view types {
    tag instant [t:instant],
    tag sorcery [t:sorcery]
    tag artifact [t:artifact],
    tag enchantment [t:enchantment],
    tag creature [t:instant],
    tag planeswalker [t:planeswalker],
    tag battle [t:battle]
}

view mana(showEmpty:true) {
    tag 0  [cmc=0]
    tag 1  [cmc=1]
    tag 2  [cmc=2]
    tag 3  [cmc=3]
    tag 4  [cmc=4]
    tag 5  [cmc=5]
    tag 6  [cmc=6]
    tag 7+ [cmc>=7]
}

view color {
    tag w [color:w]
    tag u [color:u]
    tag b [color:b]
    tag r [color:r]
    tag g [color:g]
    tag multi [c>1]
}

view produces {
    tag w [produces:w]
    tag u [produces:u]
    tag b [produces:b]
    tag r [produces:r]
    tag g [produces:g]
}

tag counterspell [otag:counterspell]
tag protection [otag:protection]
group interaction {
    tag non-creature-removal [otag:removal-artifact or otag:removal-enchantment or otag:removal-battle or otag:removal-planeswalker]
    tag creature-removal [otag:creature-removal]
    tag boardwipe [otag:boardwipe]
}

view tags {
    match ""
}

view roles {
    interaction,
    group reaction {
        protection,
        counterspell,
    },
    tag instants [t:instant or kw:flash]
}
`
		},

		minimal: {
			title: 'minimal',
			template: `domain [order:cmc]

view types {
    tag instant-sorcery [t:instant or t:sorcery],
    tag artifact-enchantment [t:artifact or t:enchantment],
    tag creature [t:instant],
    tag permanent [-t:enchantment -t:creature -t:artifact is:permanent],
}
`
		},
		empty: {
			title: 'empty',
			template: `domain [order:cmc]`
		}
	}
};
