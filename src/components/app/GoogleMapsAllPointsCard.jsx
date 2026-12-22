import React, { useMemo, useState } from 'react';
import { Check, Copy, Download, ExternalLink, MapPin } from 'lucide-react';
import Button from '../ui/Button';
import {
    buildAllPointsGoogleMapsBlocks,
    buildRouteGpx,
    buildRouteKml
} from '../../utils/routeExport';
import { pluralize } from '../../utils/navigation';

const downloadTextFile = (content, fileName, type) => {
    const blob = new Blob([content], { type });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = fileName;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
};

// Todos os pontos no Google Maps: o Google aceita no máximo 10 paradas por
// link (9 no meio + a última), então rota grande abre em partes encadeadas.
// Para ver tudo de uma vez, o arquivo KML entra no Google My Maps.
const GoogleMapsAllPointsCard = ({
    items = [],
    stopStatuses = {},
    deliveryCountMode = 'packages',
    onFeedback
}) => {
    const [onlyPending, setOnlyPending] = useState(true);
    const [copied, setCopied] = useState(false);
    const [openedBlocks, setOpenedBlocks] = useState(() => new Set());

    const { blocks, totalStops, skipped, hasOversizedUrl } = useMemo(
        () => buildAllPointsGoogleMapsBlocks(items, { onlyPending, stopStatuses, deliveryCountMode }),
        [items, onlyPending, stopStatuses, deliveryCountMode]
    );

    const nextUnopenedIndex = useMemo(() => {
        const found = blocks.find((block) => !openedBlocks.has(`${onlyPending ? 'p' : 'a'}:${block.fromOrder}-${block.toOrder}`));
        return found ? found.index : blocks[0]?.index;
    }, [blocks, openedBlocks, onlyPending]);

    const openBlock = (block) => {
        const key = `${onlyPending ? 'p' : 'a'}:${block.fromOrder}-${block.toOrder}`;
        setOpenedBlocks((prev) => {
            const next = new Set(prev);
            next.add(key);
            return next;
        });
        window.open(block.url, '_blank', 'noopener,noreferrer');
    };

    if (!Array.isArray(items) || items.length < 2) return null;

    const copyLinks = async () => {
        const text = blocks
            .map((block) => `Paradas ${block.fromOrder} a ${block.toOrder}: ${block.url}`)
            .join('\n');
        try {
            await navigator.clipboard.writeText(text);
            setCopied(true);
            onFeedback?.(
                blocks.length === 1
                    ? 'Link do Google Maps copiado.'
                    : `${blocks.length} links do Google Maps copiados, na ordem da rota.`,
                'success'
            );
        } catch {
            onFeedback?.('Não consegui copiar os links. Toque numa parte para abrir direto.', 'error');
        }
    };

    const downloadKml = () => {
        const { content, pointCount, skipped: noCoords } = buildRouteKml(items, { deliveryCountMode });
        if (pointCount === 0) {
            onFeedback?.('Nenhuma parada tem ponto no mapa ainda para baixar.', 'info');
            return;
        }
        downloadTextFile(content, 'rotaboa-rota.kml', 'application/vnd.google-earth.kml+xml;charset=utf-8');
        onFeedback?.(
            noCoords > 0
                ? `Arquivo baixado com ${pluralize(pointCount, 'ponto')}. ${pluralize(noCoords, 'parada')} sem ponto no mapa ficou de fora. Abra no Google My Maps para ver tudo de uma vez.`
                : `Arquivo baixado com todos os ${pluralize(pointCount, 'ponto')}. Abra no Google My Maps para ver tudo de uma vez.`,
            'success'
        );
    };

    const downloadGpx = () => {
        const { content, pointCount } = buildRouteGpx(items, { deliveryCountMode });
        if (pointCount === 0) {
            onFeedback?.('Nenhuma parada tem ponto no mapa ainda para baixar.', 'info');
            return;
        }
        downloadTextFile(content, 'rotaboa-rota.gpx', 'application/gpx+xml;charset=utf-8');
        onFeedback?.(`Arquivo GPX baixado com ${pluralize(pointCount, 'ponto')}, na ordem da rota.`, 'success');
    };

    return (
        <div className="maps-blocks-wrap">
            <div className="maps-blocks-head">
                <span className="settings-group-label">
                    <MapPin size={14} aria-hidden="true" /> Todos os pontos no Google Maps
                </span>
                <button
                    type="button"
                    className="chip-btn"
                    onClick={() => { setOnlyPending((prev) => !prev); setCopied(false); setOpenedBlocks(new Set()); }}
                    aria-pressed={onlyPending}
                >
                    {onlyPending ? 'Mostrar todas as paradas' : 'Mostrar só as que faltam'}
                </button>
            </div>

            {blocks.length === 0 ? (
                <p className="clean-muted">
                    {onlyPending
                        ? 'Nenhuma entrega faltando para abrir no Google Maps. Toque em “Mostrar todas as paradas” para rever a rota inteira.'
                        : 'Nenhuma parada com endereço para abrir no Google Maps.'}
                </p>
            ) : (
                <>
                    <p className="clean-muted">
                        {blocks.length === 1
                            ? `${pluralize(totalStops, 'parada')} ${totalStops === 1 ? 'cabe' : 'cabem'} num link só. Toque para abrir a rota inteira no Google Maps.`
                            : `O Google Maps aceita no máximo 10 paradas por link, então suas ${pluralize(totalStops, 'parada')} abrem em ${blocks.length} partes, na ordem. Abra uma parte, entregue, depois abra a próxima.`}
                        {skipped > 0 && ` ${pluralize(skipped, 'parada')} sem endereço ficou de fora.`}
                    </p>
                    {hasOversizedUrl && (
                        <p className="field-hint">
                            Um endereço ficou grande demais para o limite de link do Google Maps. Se o link não abrir direito, baixe o arquivo KML abaixo.
                        </p>
                    )}
                    <div className="maps-blocks-grid">
                        {blocks.map((block) => {
                            const key = `${onlyPending ? 'p' : 'a'}:${block.fromOrder}-${block.toOrder}`;
                            const isOpened = openedBlocks.has(key);
                            const isSuggested = block.index === nextUnopenedIndex && !isOpened;
                            return (
                                <Button
                                    key={`all-points-${block.index}`}
                                    variant={isSuggested ? 'primary' : 'outline'}
                                    size="sm"
                                    className="maps-block-btn tabular-nums"
                                    onClick={() => openBlock(block)}
                                >
                                    {isOpened
                                        ? <Check size={12} aria-hidden="true" />
                                        : <ExternalLink size={12} aria-hidden="true" />}
                                    {blocks.length === 1
                                        ? `Abrir ${pluralize(block.stopCount, 'parada')} no Google Maps`
                                        : `Parte ${block.index}: paradas ${block.fromOrder} a ${block.toOrder}${isOpened ? ' (aberta)' : ''}`}
                                </Button>
                            );
                        })}
                    </div>
                    <div className="field-grid-2">
                        <Button variant="outline" size="sm" fullWidth onClick={copyLinks}>
                            <Copy size={14} aria-hidden="true" /> {copied ? 'Links copiados' : 'Copiar os links'}
                        </Button>
                        <Button variant="outline" size="sm" fullWidth onClick={downloadKml}>
                            <Download size={14} aria-hidden="true" /> Baixar todos os pontos (KML)
                        </Button>
                    </div>
                    <p className="clean-muted">
                        Quer ver todos os pontos de uma vez? Baixe o arquivo KML e importe no
                        {' '}
                        <a
                            href="https://www.google.com/maps/d/"
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-link-btn"
                        >
                            Google My Maps
                        </a>
                        {' '}
                        (no navegador). Ele leva só a ordem e o endereço de cada parada,
                        sem telefone de cliente.
                        {' '}
                        <button type="button" className="text-link-btn" onClick={downloadGpx}>
                            Baixar em GPX
                        </button>
                    </p>
                </>
            )}
        </div>
    );
};

export default GoogleMapsAllPointsCard;
