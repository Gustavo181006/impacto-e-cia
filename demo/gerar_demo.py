"""Gera a DEMONSTRAÇÃO do sistema (site/demo/sistema/index.html) a partir da tela de produção.

A tela é a mesma de produção; só mudam os arquivos que ela carrega:
- no lugar do supabase-js e do config.js de produção entram site/demo/demo-supabase.js (banco simulado que vive
  só no navegador de quem abre a demonstração) e site/demo/demo-config.js (sem endereço nem chave de produção);
- as chaves guardadas no navegador ganham nomes próprios, para não tocar no que a produção guarda no mesmo aparelho;
- sem manifesto de app (a demonstração não é instalável) e fora dos buscadores.

Rode de novo sempre que a tela de produção mudar:  python3 demo/gerar_demo.py
Cada troca é conferida: se a tela de produção mudar a ponto de uma troca não encontrar o texto, o script para.
"""
import os, sys

RAIZ = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
ORIGEM = os.path.join(RAIZ, 'site', 'sistema', 'index.html')
DESTINO = os.path.join(RAIZ, 'site', 'demo', 'sistema', 'index.html')

# (texto de produção, texto da demonstração, quantas vezes deve aparecer)
TROCAS = [
    ('<title>Impacto e Cia</title>', '<title>Impacto e Cia — demonstração</title>\n<meta name="robots" content="noindex,nofollow">', 1),
    ('<link rel="manifest" href="../manifest.webmanifest">\n', '', 1),
    ('<script src="../vendor/supabase.js"></script>', '<script src="../demo-supabase.js"></script>', 1),
    ('<script src="../config.js"></script>', '<script src="../demo-config.js"></script>', 1),
    ('"../icones/', '"../../icones/', 2),
    ('"../shared/', '"../../shared/', 2),
    ("'../vendor/pdfjs/", "'../../vendor/pdfjs/", 2),
    ('"../modulos/', '"../../modulos/', 7),
    ("location.href='../instalacao/'", "location.href='./'", 1),
    ("CH_SESSAO='impacto-e-cia-sessao',CH_ABA='ic-aba',CH_PERM='ic-permanecer',CH_AVISO='ic-aviso',CH_TENT='ic-tentativas'",
     "CH_SESSAO='icdemo-sessao',CH_ABA='icdemo-aba',CH_PERM='icdemo-permanecer',CH_AVISO='icdemo-aviso',CH_TENT='icdemo-tentativas'", 1),
    ("'ic-prova'", "'icdemo-prova'", 2),
    ("'ic-fila-'", "'icdemo-fila-'", 1),
    ("'ic-ultimo-usuario'", "'icdemo-ultimo-usuario'", 2),
]
PROIBIDO = ['supabase.co', 'sb_publishable_', '../config.js', '../vendor/supabase.js', "'ic-"]


def gerar():
    html = open(ORIGEM, encoding='utf-8').read()
    for velho, novo, n in TROCAS:
        achou = html.count(velho)
        if achou != n:
            sys.exit(f'ERRO: "{velho}" aparece {achou} vez(es) na tela de produção (esperado {n}). Revise demo/gerar_demo.py.')
        html = html.replace(velho, novo)
    for p in PROIBIDO:
        if p in html:
            sys.exit(f'ERRO: a demonstração ainda contém "{p}".')
    aviso = '<!-- GERADO por demo/gerar_demo.py a partir de site/sistema/index.html. Não edite à mão. -->\n'
    os.makedirs(os.path.dirname(DESTINO), exist_ok=True)
    open(DESTINO, 'w', encoding='utf-8').write(html.replace('<!DOCTYPE html>\n', '<!DOCTYPE html>\n' + aviso, 1))
    print('Demonstração gerada em', os.path.relpath(DESTINO, RAIZ))


if __name__ == '__main__':
    gerar()
